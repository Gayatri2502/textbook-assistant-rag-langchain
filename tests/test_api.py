import time

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch, fake_ollama):
    from textbook_assistant import app as module
    monkeypatch.setattr(module, "library", tmp_path / "library")
    (tmp_path / "library").mkdir()
    module.cache.clear()
    return TestClient(module.app)


def wait(client, job):
    for _ in range(200):
        job = client.get(f"/api/jobs/{job['id']}").json()
        if job["status"] != "running":
            return job
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def upload(client, pdf, dense="true"):
    with pdf.open("rb") as handle:
        response = client.post("/api/books", files={"file": ("physiology.pdf", handle, "application/pdf")},
                               data={"size": "400", "overlap": "40", "dense": dense})
    assert response.status_code == 202, response.text
    job = wait(client, response.json())
    assert job["status"] == "done", job
    return job["result"]


def test_rejects_invalid_pdf_and_unknown_books(client):
    bad = client.post("/api/books", files={"file": ("bad.pdf", b"not a pdf", "application/pdf")}, data={"dense": "false"})
    assert bad.status_code == 422
    assert client.post("/api/books/" + "0" * 32 + "/search", json={"question": "heart"}).status_code == 404



def test_frontend_never_serves_files_outside_dist(client, tmp_path, monkeypatch):
    from textbook_assistant import app as module
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html>app</html>")
    (tmp_path / "secret.txt").write_text("secret")
    monkeypatch.setattr(module, "FRONTEND_DIR", dist)
    assert client.get("/%2e%2e/secret.txt").text == "<html>app</html>"
    assert client.get("/library/anything").text == "<html>app</html>"
    assert client.get("/api/nope").status_code == 404


def test_full_flow_index_search_answer_eval(client, textbook_pdf, fake_ollama):
    book = upload(client, textbook_pdf)
    assert book["methods"] == ["lexical", "dense", "hybrid"]
    assert [b["id"] for b in client.get("/api/books").json()] == [book["id"]]

    found = client.post(f"/api/books/{book['id']}/search", json={"question": "glomerulus", "k": 2}).json()
    assert found["method"] == "hybrid" and found["matches"][0]["page"] == 4

    compared = client.post(f"/api/books/{book['id']}/compare", json={"question": "voluntary muscle", "k": 3}).json()
    assert set(compared) == {"lexical", "dense", "hybrid"}

    extractive = client.post(f"/api/books/{book['id']}/answer",
                             json={"question": "Why is skeletal muscle called voluntary?", "mode": "extractive"}).json()
    assert extractive["claims"][0]["page"] == 2

    prompt = client.post(f"/api/books/{book['id']}/prompt", json={"question": "glomerulus"}).json()
    assert prompt["messages"][0]["role"] == "system" and prompt["approx_tokens"] > 0

    cases = client.put(f"/api/books/{book['id']}/eval/cases", json=[
        {"question": "Where is blood filtered in the kidney?", "expected_pages": [4]},
        {"question": "What joins cardiac muscle cells together?", "expected_pages": [3, 999]},
        {"question": "Capital city of Atlantis?", "answerable": False}]).json()
    assert cases[1]["expected_pages"] == [3]  # out-of-range page removed
    run = wait(client, client.post(f"/api/books/{book['id']}/eval/runs", json={"kind": "retrieval", "k": 3}).json())
    metrics = run["result"]["result"]["methods"]
    assert metrics["lexical"]["hit_at_k"] == 1.0 and metrics["lexical"]["mrr"] > 0.5
    assert run["result"]["result"]["n"] == 2
    answer_run = wait(client, client.post(f"/api/books/{book['id']}/eval/runs",
                                          json={"kind": "answer", "mode": "extractive", "k": 3}).json())
    summary = answer_run["result"]["result"]["summary"]
    assert summary["citation_precision"] == 1.0
    assert summary["abstention_accuracy"] == 1.0
    assert len(client.get(f"/api/books/{book['id']}/eval/runs").json()) == 2

    assert client.delete(f"/api/books/{book['id']}").status_code == 200
    assert client.get("/api/books").json() == []


def test_bm25_only_index_when_semantic_off(client, textbook_pdf):
    book = upload(client, textbook_pdf, dense="false")
    assert book["methods"] == ["lexical"] and book["embedding"] is None


def test_foreign_origin_is_blocked(client):
    response = client.get("/api/status", headers={"Origin": "https://evil.example"})
    assert response.status_code == 403
