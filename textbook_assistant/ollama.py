"""Minimal synchronous client for the local Ollama HTTP API.

Only documented endpoints are used: /api/tags, /api/embed and /api/chat.
"""
from __future__ import annotations

import json
from urllib.error import URLError
from urllib.request import Request, urlopen

import numpy as np

from .config import settings


class ModelUnavailable(RuntimeError):
    """Ollama is not running, or the requested model is not installed."""


def _post(path: str, payload: dict, timeout: float) -> dict:
    request = Request(settings.ollama_url + path, data=json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except (URLError, OSError) as error:
        raise ModelUnavailable(f"Ollama request to {path} failed: {error}") from error


def status() -> dict:
    """Report which configured models are installed locally."""
    try:
        with urlopen(settings.ollama_url + "/api/tags", timeout=3) as response:
            names = {m.get("name", "") for m in json.load(response).get("models", [])}
    except (URLError, OSError, ValueError):
        return {"running": False, "answer_model": settings.answer_model, "embed_model": settings.embed_model,
                "answer_ready": False, "embed_ready": False, "installed": []}

    def installed(model: str) -> bool:
        return model in names or (":" not in model and f"{model}:latest" in names)

    return {"running": True, "answer_model": settings.answer_model, "embed_model": settings.embed_model,
            "answer_ready": installed(settings.answer_model), "embed_ready": installed(settings.embed_model),
            "installed": sorted(names)}


def embed(texts: list[str], batch: int = 64, progress=None) -> np.ndarray:
    """Return L2-normalised embeddings, one row per text."""
    rows = []
    for start in range(0, len(texts), batch):
        part = texts[start:start + batch]
        data = _post("/api/embed", {"model": settings.embed_model, "input": part}, timeout=180)
        values = np.asarray(data.get("embeddings", []), dtype=np.float32)
        if values.ndim != 2 or len(values) != len(part) or not np.isfinite(values).all():
            raise ModelUnavailable("The embedding model returned invalid vectors.")
        rows.append(values / np.maximum(np.linalg.norm(values, axis=1, keepdims=True), 1e-12))
        if progress:
            progress(min(start + batch, len(texts)), len(texts))
    return np.concatenate(rows) if rows else np.zeros((0, 0), dtype=np.float32)


def chat_json(messages: list[dict], *, temperature: float = 0.1, max_tokens: int = 1500,
              num_ctx: int = 8192, model: str | None = None, schema: dict | None = None) -> dict:
    """Run a non-streaming chat call constrained to JSON (or a JSON schema) and parse it."""
    payload = {"model": model or settings.answer_model, "stream": False, "messages": messages,
               "format": schema or "json", "think": False,
               "options": {"temperature": temperature, "num_predict": max_tokens, "num_ctx": num_ctx}}
    data = _post("/api/chat", payload, timeout=600)
    content = data.get("message", {}).get("content", "")
    try:
        return json.loads(content)
    except (TypeError, ValueError) as error:
        raise ValueError("The model did not return valid JSON. Try again or lower Max tokens.") from error
