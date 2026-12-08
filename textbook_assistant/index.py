"""PDF extraction, chunking, and the searchable index (BM25 + optional MiniLM dense vectors).

Design notes
------------
* Lexical retrieval uses Okapi BM25. It is strong on exact textbook terminology
  ("sinoatrial node") and needs no model.
* Dense retrieval uses the same MiniLM family as the browser engine, served by Ollama,
  so the hosted demo and the local app rank passages with comparable vectors.
* Hybrid search fuses the two rankings with Reciprocal Rank Fusion (RRF). RRF uses
  ranks, not raw scores, so BM25 scores (unbounded) and cosine scores (-1..1) never
  need to be put on the same scale.
* Indexes are stored as JSON + .npy files. Nothing is unpickled, so a copied or
  tampered library folder cannot execute code when it is opened.
"""
from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Iterator, Literal

import numpy as np
from pypdf import PdfReader
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, CountVectorizer

from . import ollama

Method = Literal["lexical", "dense", "hybrid"]
Strategy = Literal["recursive", "fixed", "parent-child"]
FORMAT_VERSION = 2
RRF_K = 60
DENSE_FLOOR = 0.25  # cosine below this is treated as "not related" for MiniLM


def tokenize(text: str) -> list[str]:
    """Lowercase word tokens without stop words, with light plural folding."""
    tokens = []
    for word in re.findall(r"[a-z0-9]+", text.lower()):
        if word in ENGLISH_STOP_WORDS or len(word) < 2:
            continue
        if len(word) > 4 and word.endswith("s") and not word.endswith("ss"):
            word = word[:-1]
        tokens.append(word)
    return tokens


def split_page(text: str, size: int, overlap: int, strategy: str, separators: list[str]) -> Iterator[tuple[int, int]]:
    """Yield (start, end) spans that cover the page; spans overlap by `overlap` characters."""
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        if strategy != "fixed" and end < len(text):
            for separator in separators:
                boundary = text.rfind(separator, start + max(size // 2, overlap), end)
                if boundary >= 0:
                    end = boundary + len(separator)
                    break
        if text[start:end].strip():
            yield start, end
        if end == len(text):
            break
        start = max(end - overlap, start + 1)


@dataclass
class IndexSettings:
    size: int = 700
    overlap: int = 80
    strategy: Strategy = "recursive"
    separators: list[str] = field(default_factory=lambda: ["\n\n", "\n", ". ", " "])
    dense: bool = True


class BM25:
    def __init__(self, texts: list[str], k1: float = 1.5, b: float = 0.75):
        self.vectorizer = CountVectorizer(tokenizer=tokenize, lowercase=False, token_pattern=None)
        try:
            counts = self.vectorizer.fit_transform(texts).tocsr().astype(np.float32)
        except ValueError as error:
            raise ValueError("The PDF has no searchable words.") from error
        lengths = np.asarray(counts.sum(axis=1)).ravel()
        norm = k1 * (1 - b + b * lengths / max(lengths.mean(), 1e-9))
        frequency = np.diff(counts.tocsc().indptr)
        n = counts.shape[0]
        self.idf = np.log(1 + (n - frequency + 0.5) / (frequency + 0.5)).astype(np.float32)
        weighted = counts.copy()
        rows = np.repeat(np.arange(n), np.diff(counts.indptr))
        weighted.data = counts.data * (k1 + 1) / (counts.data + norm[rows])
        self.weights = weighted.tocsc()

    def query_terms(self, question: str) -> np.ndarray:
        vocabulary = self.vectorizer.vocabulary_
        return np.array(sorted({vocabulary[t] for t in tokenize(question) if t in vocabulary}), dtype=int)

    def scores(self, question: str) -> np.ndarray:
        terms = self.query_terms(question)
        if not len(terms):
            return np.zeros(self.weights.shape[0], dtype=np.float32)
        return np.asarray(self.weights[:, terms] @ self.idf[terms]).ravel()


def rrf(*rankings: np.ndarray, limit: int = 200) -> np.ndarray:
    """Reciprocal Rank Fusion over arrays of document indices (best first)."""
    scores: dict[int, float] = {}
    for order in rankings:
        for rank, index in enumerate(order[:limit], 1):
            scores[int(index)] = scores.get(int(index), 0.0) + 1 / (RRF_K + rank)
    return np.array(sorted(scores, key=lambda i: -scores[i]), dtype=int), scores


class Book:
    """An indexed textbook: page text, chunks, BM25 and optional dense vectors."""

    def __init__(self, book_id: str, name: str, page_text: dict[int, str], pages: int,
                 chunks: list[dict], options: IndexSettings, dense: np.ndarray | None,
                 created_at: float | None = None, timings: dict | None = None):
        self.id, self.name, self.page_text, self.pages = book_id, name, page_text, pages
        self.chunks, self.options, self.dense = chunks, options, dense
        self.created_at = created_at or time.time()
        self.timings = timings or {}
        self.bm25 = BM25([c["text"] for c in chunks])
        self._projection = None

    # ---------- building ----------
    @classmethod
    def from_pdf(cls, book_id: str, path: Path, name: str, options: IndexSettings,
                 max_pages: int = 5000, max_chunks: int = 100_000,
                 progress: Callable[[str, float], None] | None = None) -> "Book":
        report = progress or (lambda *_: None)
        started = time.perf_counter()
        reader = PdfReader(path)
        if reader.is_encrypted:
            raise ValueError("This PDF is encrypted. Remove the password and upload again.")
        if len(reader.pages) > max_pages:
            raise ValueError(f"Use a PDF with at most {max_pages:,} pages.")
        page_text: dict[int, str] = {}
        for number, page in enumerate(reader.pages, 1):
            text = (page.extract_text() or "").strip()
            if text:
                page_text[number] = text
            if number % 25 == 0 or number == len(reader.pages):
                report(f"Extracted text from page {number} of {len(reader.pages)}", 0.4 * number / len(reader.pages))
        if not page_text:
            raise ValueError("No selectable text found. Run OCR on scanned pages and upload again.")
        extracted = time.perf_counter()
        chunks = build_chunks(page_text, options, max_chunks)
        report(f"Split into {len(chunks):,} passages", 0.45)
        dense = None
        if options.dense:
            dense = ollama.embed([c["text"] for c in chunks],
                                 progress=lambda done, total: report(f"Embedded {done:,} of {total:,} passages",
                                                                     0.45 + 0.5 * done / total))
        book = cls(book_id, name, page_text, len(reader.pages), chunks, options, dense,
                   timings={"extract_s": round(extracted - started, 2),
                            "index_s": round(time.perf_counter() - extracted, 2)})
        report("Index ready", 1.0)
        return book

    # ---------- persistence (no pickle) ----------
    def save(self, folder: Path) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        meta = {"format": FORMAT_VERSION, "id": self.id, "name": self.name, "pages": self.pages,
                "created_at": self.created_at, "timings": self.timings,
                "options": {**self.options.__dict__}}
        (folder / "chunks.json").write_text(json.dumps(self.chunks), encoding="utf-8")
        (folder / "pages.json").write_text(json.dumps({str(k): v for k, v in self.page_text.items()}), encoding="utf-8")
        if self.dense is not None:
            np.save(folder / "dense.npy", self.dense, allow_pickle=False)
        (folder / "meta.json").write_text(json.dumps(meta), encoding="utf-8")  # written last = commit marker

    @classmethod
    def load(cls, folder: Path) -> "Book":
        meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
        if meta.get("format") != FORMAT_VERSION:
            raise ValueError("This index was made by an older version. Re-index the PDF.")
        chunks = json.loads((folder / "chunks.json").read_text(encoding="utf-8"))
        pages = {int(k): v for k, v in json.loads((folder / "pages.json").read_text(encoding="utf-8")).items()}
        dense_path = folder / "dense.npy"
        dense = np.load(dense_path, allow_pickle=False) if dense_path.exists() else None
        options = IndexSettings(**meta["options"])
        return cls(meta["id"], meta["name"], pages, meta["pages"], chunks, options, dense,
                   meta.get("created_at"), meta.get("timings"))

    # ---------- inspection ----------
    @property
    def methods(self) -> list[str]:
        return ["lexical", "dense", "hybrid"] if self.dense is not None else ["lexical"]

    def summary(self) -> dict:
        return {"id": self.id, "name": self.name, "pages": self.pages, "text_pages": len(self.page_text),
                "chunks": len(self.chunks), "methods": self.methods, "default_method": self.methods[-1],
                "embedding": {"model": ollama.settings.embed_model, "dimensions": int(self.dense.shape[1])}
                if self.dense is not None else None,
                "vocabulary": len(self.bm25.vectorizer.vocabulary_), "options": self.options.__dict__,
                "created_at": self.created_at, "timings": self.timings}

    def projection(self):
        """2-D PCA of the dense vectors (or BM25 weights) for a faithful overview map."""
        if self._projection is None:
            sample = np.unique(np.linspace(0, len(self.chunks) - 1, min(400, len(self.chunks))).astype(int))
            if self.dense is not None:
                matrix = self.dense[sample]
            else:
                matrix = self.bm25.weights.tocsr()[sample].toarray()
            mean = matrix.mean(axis=0)
            if len(sample) >= 3:
                _, singular, vt = np.linalg.svd(matrix - mean, full_matrices=False)
                axes = vt[:2]
                explained = (singular[:2] ** 2 / max((singular ** 2).sum(), 1e-12)).tolist()
            else:
                axes, explained = np.eye(2, matrix.shape[1]), [0.0, 0.0]
            self._projection = (sample, mean, axes, explained)
        return self._projection

    def map(self) -> dict:
        sample, mean, axes, explained = self.projection()
        source = self.dense if self.dense is not None else self.bm25.weights.tocsr()
        points = []
        for index in sample:
            row = source[index] if self.dense is not None else source[index].toarray()[0]
            x, y = ((row - mean) @ axes.T).tolist()
            chunk = self.chunks[index]
            points.append({"id": chunk["id"], "page": chunk["page"], "x": x, "y": y, "text": chunk["text"][:220]})
        return {"points": points, "explained_variance": explained,
                "space": "MiniLM embeddings" if self.dense is not None else "BM25 term weights"}

    def project_query(self, question: str) -> list[float] | None:
        if self.dense is None:
            return None
        _, mean, axes, _ = self.projection()
        vector = ollama.embed([question])[0]
        return ((vector - mean) @ axes.T).tolist()

    # ---------- retrieval ----------
    def search(self, question: str, k: int = 5, method: Method | None = None) -> dict:
        method = method or self.methods[-1]
        if method not in self.methods:
            raise ValueError(f"{method} search needs local embeddings. Re-index with embeddings on.")
        started = time.perf_counter()
        lexical = self.bm25.scores(question)
        lexical_order = np.argsort(-lexical, kind="stable")
        lexical_order = lexical_order[lexical[lexical_order] > 0]
        dense_scores = None
        if method in ("dense", "hybrid"):
            query = ollama.embed([question])[0]
            dense_scores = self.dense @ query
            dense_order = np.argsort(-dense_scores, kind="stable")
            dense_order = dense_order[dense_scores[dense_order] >= DENSE_FLOOR]
        if method == "lexical":
            order, fused = lexical_order, None
        elif method == "dense":
            order, fused = dense_order, None
        else:
            order, fused = rrf(lexical_order, dense_order)
        lexical_rank = {int(i): r for r, i in enumerate(lexical_order[:500], 1)}
        dense_rank = {int(i): r for r, i in enumerate(dense_order[:500], 1)} if dense_scores is not None else {}
        matches, seen = [], set()
        for index in order:
            chunk = self.chunks[int(index)]
            excerpt = self.parent_text(chunk) or chunk["text"]
            key = (chunk["page"], excerpt)
            if key in seen:
                continue
            seen.add(key)
            score = fused[int(index)] if fused is not None else (
                float(lexical[index]) if method == "lexical" else float(dense_scores[index]))
            matches.append({**chunk, "excerpt": excerpt, "score": round(float(score), 5),
                            "signals": {"bm25": round(float(lexical[index]), 3),
                                        "bm25_rank": lexical_rank.get(int(index)),
                                        "cosine": round(float(dense_scores[index]), 3) if dense_scores is not None else None,
                                        "dense_rank": dense_rank.get(int(index))}})
            if len(matches) == k:
                break
        terms = [self.bm25.vectorizer.get_feature_names_out()[t] for t in self.bm25.query_terms(question)]
        return {"method": method, "matches": matches, "searched": len(self.chunks), "query_terms": terms,
                "unknown_terms": sorted(set(tokenize(question)) - set(terms)),
                "score_label": {"lexical": "BM25", "dense": "Cosine", "hybrid": "RRF"}[method],
                "latency_ms": round((time.perf_counter() - started) * 1000, 1)}

    def parent_text(self, chunk: dict) -> str | None:
        parent = chunk.get("parent")
        if not parent:
            return None
        page, block = parent
        size = self.options.size
        text = self.page_text[page]
        return text[block * size * 3:(block + 1) * size * 3 + size].strip()

    def context_window(self, match: dict, before: int = 400, after: int = 500) -> str:
        """Widen a match to nearby sentences on the same page for generation."""
        page = self.page_text[match["page"]]
        start, end = max(0, match["start"] - before), min(len(page), match["end"] + after)
        if start:
            cut = page.find(". ", start, match["start"])
            start = cut + 2 if cut >= 0 else start
        if end < len(page):
            cut = page.rfind(". ", match["end"], end)
            end = cut + 1 if cut >= 0 else end
        return page[start:end].strip()


def build_chunks(page_text: dict[int, str], options: IndexSettings, max_chunks: int) -> list[dict]:
    if options.overlap >= options.size:
        raise ValueError("Overlap must be smaller than chunk size.")
    chunks = []
    for page, text in page_text.items():
        for start, end in split_page(text, options.size, options.overlap, options.strategy, options.separators):
            parent = [page, start // (options.size * 3)] if options.strategy == "parent-child" else None
            chunks.append({"id": len(chunks) + 1, "page": page, "text": text[start:end],
                           "start": start, "end": end, "parent": parent})
            if len(chunks) > max_chunks:
                raise ValueError("Too many passages. Increase the chunk size.")
    return chunks
