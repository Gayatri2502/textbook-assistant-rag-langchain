"""FastAPI backend for the Textbook Assistant: library, search, answers and evaluation."""
from __future__ import annotations

import json
import re
import shutil
import threading
import time
import uuid
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from . import evaluation, ollama
from .answers import DEFAULT_MAX_TOKENS, DEFAULT_TEMPERATURE, build_prompt
from .chain import build_chain
from .config import settings
from .index import Book, IndexSettings

app = FastAPI(title="Textbook Assistant · RAG + LangChain", version="2.0.0")
app.add_middleware(CORSMiddleware, allow_origins=list(settings.allowed_origins),
                   allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type"],
                   allow_private_network=True)

library = settings.library_dir
library.mkdir(parents=True, exist_ok=True)
cache: "OrderedDict[str, Book]" = OrderedDict()
cache_lock = threading.Lock()
jobs: dict[str, dict] = {}
pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="textbook-job")
FRONTEND_DIR = settings.frontend_dir
BOOK_ID = re.compile(r"[0-9a-f]{32}")


@app.middleware("http")
async def origin_guard(request: Request, call_next):
    origin = request.headers.get("origin")
    if origin and request.url.path.startswith("/api") and origin.rstrip("/") not in settings.allowed_origins:
        return JSONResponse({"detail": "This website is not allowed to use the local backend. Add its origin "
                                       "to TEXTBOOK_ALLOWED_ORIGINS and restart."}, status_code=403)
    return await call_next(request)


# ---------------- helpers ----------------
def folder(book_id: str) -> Path:
    if not BOOK_ID.fullmatch(book_id):
        raise HTTPException(404, "Book not found.")
    return library / book_id


def get_book(book_id: str) -> Book:
    path = folder(book_id)
    with cache_lock:
        if book_id in cache:
            cache.move_to_end(book_id)
            return cache[book_id]
    if not (path / "meta.json").exists():
        raise HTTPException(404, "Book not found. It may have been deleted.")
    try:
        book = Book.load(path)
    except (ValueError, KeyError, OSError) as error:
        raise HTTPException(409, str(error)) from error
    with cache_lock:
        cache[book_id] = book
        while len(cache) > 6:
            cache.popitem(last=False)
    return book


def start_job(kind: str, book_id: str | None, work) -> dict:
    job_id = uuid.uuid4().hex
    job = {"id": job_id, "kind": kind, "book_id": book_id, "status": "running", "progress": 0.0,
           "message": "Starting…", "result": None, "error": None, "created_at": time.time()}
    jobs[job_id] = job
    for stale in [k for k, v in jobs.items() if v["status"] != "running"][:-50]:
        jobs.pop(stale, None)

    def report(message: str, fraction: float):
        job.update(message=message, progress=round(max(0.0, min(1.0, fraction)), 3))

    def run():
        try:
            job["result"] = work(report)
            job.update(status="done", progress=1.0, message="Done")
        except (ValueError, ollama.ModelUnavailable) as error:
            job.update(status="failed", error=str(error))
        except Exception as error:  # pragma: no cover - surfaced to the UI
            job.update(status="failed", error=f"Unexpected error: {error.__class__.__name__}")
    pool.submit(run)
    return job


def model_error(error: Exception) -> HTTPException:
    if isinstance(error, ollama.ModelUnavailable):
        return HTTPException(503, "The local model is not reachable. Start Ollama and install the models shown in Settings.")
    return HTTPException(422, str(error))


# ---------------- status & library ----------------
@app.get("/api/status")
def status():
    return {"backend": "local", "version": app.version, "ollama": ollama.status(),
            "limits": {"max_upload_mb": settings.max_upload_bytes // 1024 // 1024, "max_pages": settings.max_pages}}


@app.get("/api/books")
def list_books():
    books = []
    for meta_path in sorted(library.glob("*/meta.json"), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            books.append({"id": meta["id"], "name": meta["name"], "pages": meta["pages"],
                          "created_at": meta.get("created_at"), "dense": (meta_path.parent / "dense.npy").exists(),
                          "outdated": meta.get("format") != 2})
        except (ValueError, KeyError, OSError):
            continue
    return books


@app.post("/api/books", status_code=202)
def upload(file: UploadFile | None = File(None), size: int = Form(700, ge=150, le=3500),
           overlap: int = Form(80, ge=0, le=500),
           strategy: Literal["recursive", "fixed", "parent-child"] = Form("recursive"),
           dense: bool = Form(True), separators: str = Form(r"\n\n|\n|. | ")):
    if file is None:
        raise HTTPException(422, "Choose a PDF.")
    if overlap >= size:
        raise HTTPException(422, "Overlap must be smaller than chunk size.")
    if dense and not ollama.status()["embed_ready"]:
        raise HTTPException(503, f"Semantic search needs `ollama pull {settings.embed_model}`. "
                                 "Install it, or turn semantic search off to index with BM25 only.")
    options = IndexSettings(size=size, overlap=overlap, strategy=strategy, dense=dense,
                            separators=[s.replace(r"\n", "\n") for s in separators[:200].split("|") if s])
    book_id = uuid.uuid4().hex
    target = library / book_id
    target.mkdir()
    pdf_path = target / "original.pdf"
    total = 0
    try:
        with file.file as source, pdf_path.open("wb") as output:
            for block in iter(lambda: source.read(1024 * 1024), b""):
                if total == 0 and b"%PDF-" not in block[:1024]:
                    raise ValueError("Upload a valid PDF document.")
                total += len(block)
                if total > settings.max_upload_bytes:
                    raise ValueError("The PDF exceeds the upload limit.")
                output.write(block)
    except ValueError as error:
        shutil.rmtree(target, ignore_errors=True)
        raise HTTPException(422, str(error)) from error
    name = Path(file.filename or "Textbook.pdf").name[:200]

    def work(report):
        try:
            book = Book.from_pdf(book_id, pdf_path, name, options, settings.max_pages, settings.max_chunks, report)
            book.save(target)
        except Exception:
            shutil.rmtree(target, ignore_errors=True)
            raise
        with cache_lock:
            cache[book_id] = book
        return book.summary()
    return start_job("index", book_id, work)


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    if job_id not in jobs:
        raise HTTPException(404, "Job not found. Jobs are forgotten when the server restarts.")
    return jobs[job_id]


@app.get("/api/books/{book_id}")
def book_summary(book_id: str):
    return get_book(book_id).summary()


@app.delete("/api/books/{book_id}")
def delete_book(book_id: str):
    path = folder(book_id)
    if not path.exists():
        raise HTTPException(404, "Book not found.")
    with cache_lock:
        cache.pop(book_id, None)
    shutil.rmtree(path)
    return {"deleted": book_id}


@app.get("/api/books/{book_id}/pdf")
def original_pdf(book_id: str):
    path = folder(book_id) / "original.pdf"
    if not path.exists():
        raise HTTPException(404, "The original PDF is not stored for this book.")
    return FileResponse(path, media_type="application/pdf")


@app.get("/api/books/{book_id}/chunks")
def browse_chunks(book_id: str, offset: int = 0, limit: int = 30, page: int | None = None):
    book = get_book(book_id)
    rows = [c for c in book.chunks if page is None or c["page"] == page]
    limit = max(1, min(limit, 100))
    return {"total": len(rows), "offset": offset, "chunks": rows[offset:offset + limit]}


@app.get("/api/books/{book_id}/map")
def embedding_map(book_id: str):
    return get_book(book_id).map()


# ---------------- search & answers ----------------
class SearchRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1200)
    k: int = Field(default=5, ge=1, le=20)
    method: Literal["lexical", "dense", "hybrid"] | None = None
    project: bool = False


@app.post("/api/books/{book_id}/search")
def search(book_id: str, request: SearchRequest):
    book = get_book(book_id)
    try:
        result = book.search(request.question, request.k, request.method)
        if request.project:
            result["query_point"] = book.project_query(request.question)
        return result
    except (ValueError, ollama.ModelUnavailable) as error:
        raise model_error(error) from error


@app.post("/api/books/{book_id}/compare")
def compare(book_id: str, request: SearchRequest):
    book = get_book(book_id)
    try:
        return {method: book.search(request.question, request.k, method) for method in book.methods}
    except (ValueError, ollama.ModelUnavailable) as error:
        raise model_error(error) from error


class AnswerRequest(SearchRequest):
    mode: Literal["extractive", "generated"] = "generated"
    temperature: float = Field(default=DEFAULT_TEMPERATURE, ge=0, le=1)
    max_tokens: int = Field(default=DEFAULT_MAX_TOKENS, ge=200, le=8192)
    allow_general: bool = False
    verify: bool = True


def gather(book: Book, request: AnswerRequest) -> list[dict]:
    k = max(request.k, 6) if request.mode == "generated" else request.k
    matches = book.search(request.question, k, request.method)["matches"]
    if request.mode == "generated":
        for match in matches:
            match["excerpt"] = book.context_window(match)
    return matches


@app.post("/api/books/{book_id}/answer")
def answer(book_id: str, request: AnswerRequest):
    book = get_book(book_id)
    if request.mode == "generated" and not ollama.status()["answer_ready"]:
        raise HTTPException(503, f"Generated answers need `ollama pull {settings.answer_model}`. "
                                 "Use Extractive mode meanwhile.")
    try:
        return build_chain(book).invoke(request.model_dump())
    except (ValueError, ollama.ModelUnavailable) as error:
        raise model_error(error) from error


@app.post("/api/books/{book_id}/prompt")
def prompt_preview(book_id: str, request: AnswerRequest):
    """Show exactly what the answer model would receive (Playground)."""
    book = get_book(book_id)
    try:
        matches = gather(book, request)
    except (ValueError, ollama.ModelUnavailable) as error:
        raise model_error(error) from error
    messages = build_prompt(request.question, matches, request.allow_general)
    return {"messages": messages, "characters": sum(len(m["content"]) for m in messages),
            "approx_tokens": sum(len(m["content"]) for m in messages) // 4}


# ---------------- evaluation ----------------
def cases_path(book_id: str) -> Path:
    return folder(book_id) / "eval_cases.json"


def read_cases(book_id: str) -> list[dict]:
    path = cases_path(book_id)
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else []


class Case(BaseModel):
    id: str | None = None
    question: str = Field(min_length=2, max_length=1200)
    expected_pages: list[int] = []
    answerable: bool = True
    source: Literal["manual", "synthetic"] = "manual"


@app.get("/api/books/{book_id}/eval/cases")
def list_cases(book_id: str):
    get_book(book_id)
    return read_cases(book_id)


@app.put("/api/books/{book_id}/eval/cases")
def save_cases(book_id: str, cases: list[Case]):
    book = get_book(book_id)
    stored = []
    for case in cases[:500]:
        pages = [p for p in case.expected_pages if 1 <= p <= book.pages]
        item = evaluation.new_case(case.question, pages, case.answerable, case.source)
        item["id"] = case.id or item["id"]
        stored.append(item)
    cases_path(book_id).write_text(json.dumps(stored, indent=1), encoding="utf-8")
    return stored


class GenerateCases(BaseModel):
    count: int = Field(default=10, ge=1, le=50)


@app.post("/api/books/{book_id}/eval/generate", status_code=202)
def generate_cases(book_id: str, request: GenerateCases):
    book = get_book(book_id)
    if not ollama.status()["answer_ready"]:
        raise HTTPException(503, f"Generating test questions needs `ollama pull {settings.answer_model}`.")

    def work(report):
        created = evaluation.generate_cases(book, request.count,
                                            progress=lambda d, t: report(f"Wrote {d} of {t} questions", d / t))
        merged = read_cases(book_id) + created
        cases_path(book_id).write_text(json.dumps(merged, indent=1), encoding="utf-8")
        return merged
    return start_job("generate_cases", book_id, work)


class EvalRequest(BaseModel):
    kind: Literal["retrieval", "answer"] = "retrieval"
    methods: list[Literal["lexical", "dense", "hybrid"]] = []
    k: int = Field(default=5, ge=1, le=20)
    mode: Literal["extractive", "generated"] = "extractive"
    allow_general: bool = False


@app.post("/api/books/{book_id}/eval/runs", status_code=202)
def run_eval(book_id: str, request: EvalRequest):
    book = get_book(book_id)
    cases = read_cases(book_id)
    if not cases:
        raise HTTPException(422, "Add or generate test questions first.")
    methods = [m for m in (request.methods or book.methods) if m in book.methods] or book.methods

    def work(report):
        progress = lambda d, t: report(f"Evaluated {d} of {t}", d / max(t, 1))  # noqa: E731
        if request.kind == "retrieval":
            result = evaluation.retrieval_metrics(book, cases, methods, request.k, progress)
        else:
            result = evaluation.answer_metrics(book, cases, methods[-1], request.k, request.mode,
                                               request.allow_general, progress)
        record = {"id": uuid.uuid4().hex[:12], "kind": request.kind, "created_at": time.time(),
                  "config": {**request.model_dump(), "methods": methods,
                             "index": book.options.__dict__}, "result": result}
        runs = folder(book_id) / "eval_runs"
        runs.mkdir(exist_ok=True)
        (runs / f"{record['id']}.json").write_text(json.dumps(record), encoding="utf-8")
        return record
    return start_job("evaluation", book_id, work)


@app.get("/api/books/{book_id}/eval/runs")
def list_runs(book_id: str):
    get_book(book_id)
    runs = folder(book_id) / "eval_runs"
    records = [json.loads(p.read_text(encoding="utf-8")) for p in runs.glob("*.json")] if runs.exists() else []
    return sorted(records, key=lambda r: r["created_at"], reverse=True)


# ---------------- frontend ----------------
@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/{path:path}", include_in_schema=False)
def frontend(path: str):
    dist = FRONTEND_DIR
    if path.startswith("api/"):
        raise HTTPException(404, "Unknown API route.")
    candidate = (dist / path).resolve()
    if path and candidate.is_file() and dist.resolve() in candidate.parents:
        return FileResponse(candidate)
    index = dist / "index.html"
    if not index.exists():
        return JSONResponse({"detail": "Frontend not built. Run `npm run build` in frontend/ (or ./run.sh)."}, 503)
    return FileResponse(index)
