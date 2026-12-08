"""The question-answering pipeline as a LangChain (LCEL) runnable chain.

    retrieve  →  widen  →  answer

Each step is a RunnableLambda, so the chain supports .invoke, .batch (used by evaluation)
and LangChain callbacks/tracing without changing the steps themselves.
"""
from __future__ import annotations

from langchain_core.runnables import Runnable, RunnableLambda

from .answers import answer_question
from .index import Book


def build_chain(book: Book) -> Runnable:
    def retrieve(request: dict) -> dict:
        k = max(request.get("k", 5), 6) if request.get("mode") == "generated" else request.get("k", 5)
        return {**request, "matches": book.search(request["question"], k, request.get("method"))["matches"]}

    def widen(state: dict) -> dict:
        if state.get("mode") == "generated":
            for match in state["matches"]:
                match["excerpt"] = book.context_window(match)
        return state

    def answer(state: dict) -> dict:
        result = answer_question(state["question"], state["matches"], state.get("mode", "extractive"),
                                 temperature=state.get("temperature", 0.1), max_tokens=state.get("max_tokens", 1500),
                                 allow_general=state.get("allow_general", False), check=state.get("verify", True))
        return {**result, "passages": state["matches"]}

    return (RunnableLambda(retrieve).with_config(run_name="retrieve")
            | RunnableLambda(widen).with_config(run_name="widen_context")
            | RunnableLambda(answer).with_config(run_name="grounded_answer"))
