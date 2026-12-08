"""Accuracy evaluation for retrieval and answers.

A test case is {"id", "question", "expected_pages": [int], "answerable": bool, "source": "manual"|"synthetic"}.

Retrieval metrics (per method)
  hit@k      share of answerable cases with at least one expected page in the top k
  recall@k   mean share of expected pages found in the top k
  MRR        mean reciprocal rank of the first correct page (0 when missed)
  latency    mean milliseconds per search

Answer metrics (generated or extractive)
  answered rate          answerable cases that produced at least one cited claim
  citation precision     cited claims whose page is an expected page
  grounded rate          cited claims that passed the support verifier (generated mode)
  rejection rate         model claims dropped by provenance or support checks
  abstention accuracy    unanswerable cases correctly returned "not_found"

Synthetic cases are produced by asking the local model to write one question that a
sampled passage answers. They are a cheap, unbiased-by-hand test set, but they tend to
reuse the passage's wording, so they flatter lexical search. Add manual paraphrased
cases for an honest picture.
"""
from __future__ import annotations

import random
import statistics
import time
import uuid

from . import ollama
from .chain import build_chain
from .index import Book

QUESTION_SYSTEM = (
    "You write exam questions. Given one textbook passage, write ONE specific question that the passage "
    "fully answers, using your own wording where possible (avoid copying long phrases). The question must "
    "make sense without seeing the passage. If the passage is a table of contents, index, references, or "
    "too fragmentary, return usable:false. Return JSON {\"usable\": bool, \"question\": string}."
)


def new_case(question: str, expected_pages: list[int], answerable: bool = True, source: str = "manual") -> dict:
    return {"id": uuid.uuid4().hex[:10], "question": question.strip(), "expected_pages": sorted(set(expected_pages)),
            "answerable": answerable and bool(expected_pages), "source": source}


def generate_cases(book: Book, count: int = 10, seed: int = 7, progress=None) -> list[dict]:
    rng = random.Random(seed)
    candidates = [c for c in book.chunks if len(c["text"].split()) >= 40]
    rng.shuffle(candidates)
    cases = []
    for chunk in candidates[: count * 3]:
        if len(cases) >= count:
            break
        reply = ollama.chat_json([{"role": "system", "content": QUESTION_SYSTEM},
                                  {"role": "user", "content": chunk["text"]}], temperature=0.3, max_tokens=200)
        question = reply.get("question") if isinstance(reply, dict) else None
        if reply.get("usable") is True and isinstance(question, str) and 12 <= len(question) <= 300:
            cases.append(new_case(question, [chunk["page"]], True, "synthetic"))
            if progress:
                progress(len(cases), count)
    return cases


def retrieval_metrics(book: Book, cases: list[dict], methods: list[str], k: int = 5, progress=None) -> dict:
    answerable = [c for c in cases if c.get("answerable") and c.get("expected_pages")]
    results = {}
    total = len(answerable) * len(methods)
    done = 0
    for method in methods:
        rows = []
        for case in answerable:
            response = book.search(case["question"], k, method)
            pages = [m["page"] for m in response["matches"]]
            expected = set(case["expected_pages"])
            first = next((rank for rank, page in enumerate(pages, 1) if page in expected), None)
            rows.append({"case": case["id"], "question": case["question"], "expected": sorted(expected),
                         "retrieved": pages, "hit": first is not None, "rank": first,
                         "recall": len(expected & set(pages)) / len(expected),
                         "latency_ms": response["latency_ms"]})
            done += 1
            if progress:
                progress(done, total)
        n = max(len(rows), 1)
        results[method] = {
            "hit_at_k": round(sum(r["hit"] for r in rows) / n, 4),
            "recall_at_k": round(sum(r["recall"] for r in rows) / n, 4),
            "mrr": round(sum(1 / r["rank"] for r in rows if r["rank"]) / n, 4),
            "latency_ms": round(statistics.fmean(r["latency_ms"] for r in rows), 1) if rows else 0,
            "cases": rows,
        }
    return {"k": k, "n": len(answerable), "methods": results}


def answer_metrics(book: Book, cases: list[dict], method: str, k: int, mode: str,
                   allow_general: bool = False, progress=None) -> dict:
    rows = []
    chain = build_chain(book)
    for index, case in enumerate(cases, 1):
        started = time.perf_counter()
        try:
            result = chain.invoke({"question": case["question"], "k": k, "method": method, "mode": mode,
                                   "allow_general": allow_general})
            error = None
        except (ValueError, ollama.ModelUnavailable) as exc:
            result, error = {"status": "error", "claims": [], "rejected": []}, str(exc)
        cited = [c for c in result["claims"] if not c.get("general")]
        expected = set(case.get("expected_pages") or [])
        rows.append({"case": case["id"], "question": case["question"], "answerable": case.get("answerable", True),
                     "status": result["status"], "error": error, "cited": len(cited),
                     "cited_pages": sorted({c["page"] for c in cited}),
                     "correct_citations": sum(c["page"] in expected for c in cited),
                     "verified": sum(bool(c.get("verified")) for c in cited),
                     "rejected": len(result["rejected"]),
                     "seconds": round(time.perf_counter() - started, 2)})
        if progress:
            progress(index, len(cases))
    answerable = [r for r in rows if r["answerable"]]
    negatives = [r for r in rows if not r["answerable"]]
    cited_total = sum(r["cited"] for r in answerable)
    proposed = sum(r["cited"] + r["rejected"] for r in rows)

    def ratio(a, b):
        return round(a / b, 4) if b else None

    return {"mode": mode, "method": method, "k": k, "n": len(rows), "summary": {
        "answered_rate": ratio(sum(r["cited"] > 0 for r in answerable), len(answerable)),
        "citation_precision": ratio(sum(r["correct_citations"] for r in answerable), cited_total),
        "grounded_rate": ratio(sum(r["verified"] for r in rows), sum(r["cited"] for r in rows)) if mode == "generated" else None,
        "rejection_rate": ratio(sum(r["rejected"] for r in rows), proposed),
        "abstention_accuracy": ratio(sum(r["status"] == "not_found" for r in negatives), len(negatives)),
        "errors": sum(r["error"] is not None for r in rows),
        "mean_seconds": round(statistics.fmean(r["seconds"] for r in rows), 2) if rows else 0,
    }, "cases": rows}
