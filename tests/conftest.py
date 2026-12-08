"""Shared fixtures: a small multi-page textbook PDF and a deterministic fake Ollama."""
from __future__ import annotations

import hashlib
import re

import numpy as np
import pytest
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate

# Original teaching text written for these tests (not copied from any textbook).
PAGES = [
    ("Cardiac conduction",
     "The sinoatrial node is a cluster of specialised cells in the wall of the right atrium. "
     "It produces electrical impulses on its own and therefore sets the pace of every heartbeat. "
     "For this reason the sinoatrial node is often called the natural pacemaker of the heart. "
     "Impulses then travel to the atrioventricular node, which delays them briefly so the atria can finish contracting."),
    ("Skeletal muscle",
     "Skeletal muscle fibres are long, striated and contain many nuclei. "
     "They contract only when a motor neuron releases acetylcholine at the neuromuscular junction. "
     "Because contraction is under conscious control, skeletal muscle is described as voluntary muscle."),
    ("Cardiac muscle",
     "Cardiac muscle cells are striated like skeletal muscle but are branched and usually have one nucleus. "
     "Intercalated discs join neighbouring cells and contain gap junctions that let impulses spread quickly. "
     "Cardiac muscle contracts involuntarily and resists fatigue."),
    ("Kidney filtration",
     "Each kidney contains around one million nephrons. "
     "Blood is filtered in the glomerulus, a knot of capillaries surrounded by the Bowman capsule. "
     "The filtrate then passes along the tubule, where water, glucose and salts are reabsorbed."),
]


@pytest.fixture()
def textbook_pdf(tmp_path):
    path = tmp_path / "physiology.pdf"
    styles = getSampleStyleSheet()
    story = []
    for index, (title, body) in enumerate(PAGES):
        story += [Paragraph(title, styles["Heading1"]), Paragraph(body, styles["BodyText"])]
        if index < len(PAGES) - 1:
            story.append(PageBreak())
    SimpleDocTemplate(str(path), pagesize=A4).build(story)
    return path


def fake_vector(text: str, dims: int = 64) -> np.ndarray:
    """Bag-of-hashed-words vector: deterministic and loosely semantic (shared words → similar)."""
    vector = np.zeros(dims, dtype=np.float32)
    for word in re.findall(r"[a-z]+", text.lower()):
        if len(word) > 3:
            vector[int(hashlib.md5(word[:6].encode()).hexdigest(), 16) % dims] += 1
    return vector / max(np.linalg.norm(vector), 1e-9)


@pytest.fixture()
def fake_ollama(monkeypatch, tmp_path):
    from textbook_assistant import ollama

    replies: list = []
    calls: list = []

    def embed(texts, batch=64, progress=None):
        if progress:
            progress(len(texts), len(texts))
        return np.stack([fake_vector(t) for t in texts])

    def chat_json(messages, **kwargs):
        calls.append({"messages": messages, **kwargs})
        reply = replies.pop(0) if replies else {}
        return reply(messages) if callable(reply) else reply

    monkeypatch.setattr(ollama, "embed", embed)
    monkeypatch.setattr(ollama, "chat_json", chat_json)
    monkeypatch.setattr(ollama, "status", lambda: {"running": True, "answer_ready": True, "embed_ready": True,
                                                   "answer_model": "test", "embed_model": "test", "installed": []})
    return {"replies": replies, "calls": calls}
