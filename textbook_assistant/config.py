"""Runtime settings. Every value can be overridden with an environment variable."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent
PROJECT_DIR = PACKAGE_DIR.parent


@dataclass(frozen=True)
class Settings:
    ollama_url: str
    answer_model: str
    embed_model: str
    library_dir: Path
    frontend_dir: Path
    max_upload_bytes: int
    max_pages: int
    max_chunks: int
    allowed_origins: tuple[str, ...]


def load_settings() -> Settings:
    origins = os.getenv(
        "TEXTBOOK_ALLOWED_ORIGINS",
        "http://127.0.0.1:8001,http://localhost:8001,http://127.0.0.1:5173,http://localhost:5173,"
        "https://textbook-assistant-rag-langchain.vercel.app",
    )
    return Settings(
        ollama_url=os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/"),
        answer_model=os.getenv("TEXTBOOK_ANSWER_MODEL", "nemotron-3-nano:4b"),
        embed_model=os.getenv("TEXTBOOK_EMBED_MODEL", "all-minilm"),
        library_dir=Path(os.getenv("TEXTBOOK_LIBRARY", str(PROJECT_DIR / ".textbooks"))),
        frontend_dir=Path(os.getenv("TEXTBOOK_FRONTEND", str(PROJECT_DIR / "frontend" / "dist"))),
        max_upload_bytes=int(os.getenv("TEXTBOOK_MAX_UPLOAD_MB", "500")) * 1024 * 1024,
        max_pages=5000,
        max_chunks=100_000,
        allowed_origins=tuple(o.strip().rstrip("/") for o in origins.split(",") if o.strip()),
    )


settings = load_settings()
