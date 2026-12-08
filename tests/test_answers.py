from textbook_assistant import answers

PASSAGE = ("The sinoatrial node is a cluster of specialised cells in the wall of the right atrium. "
           "It produces electrical impulses on its own and therefore sets the pace of every heartbeat.")
MATCHES = [{"id": 7, "page": 12, "excerpt": PASSAGE, "score": 1.0}]


def test_extractive_answer_quotes_source_exactly():
    result = answers.answer_question("What sets the pace of the heartbeat?", MATCHES, "extractive")
    claim = result["claims"][0]
    assert claim["quote"] in PASSAGE and claim["page"] == 12
    assert PASSAGE[claim["offset"]:].startswith(claim["quote"])


def test_generated_claims_resolve_line_ranges_and_drop_bad_citations(fake_ollama):
    fake_ollama["replies"] += [
        {"status": "answered", "claims": [
            {"heading": "Pacemaker", "text": "The SA node sets the heart's pace.", "passage": 1, "first_line": 2, "last_line": 2},
            {"text": "Invented passage", "passage": 9, "first_line": 1},
            {"text": "Invented line", "passage": 1, "first_line": 40},
            {"text": "Uncited background", "general": True},
        ]},
        {"results": [{"id": 0, "supported": True}]},
    ]
    result = answers.answer_question("What does the SA node do?", MATCHES, "generated")
    assert [c["text"] for c in result["claims"]] == ["The SA node sets the heart's pace."]
    assert result["claims"][0]["quote"].startswith("It produces electrical impulses")
    assert result["claims"][0]["verified"] is True
    assert len(result["rejected"]) == 3
    assert result["status"] == "partial"


def test_verifier_removes_unsupported_claims(fake_ollama):
    fake_ollama["replies"] += [
        {"status": "answered", "claims": [
            {"text": "The SA node beats 300 times a minute.", "passage": 1, "first_line": 2}]},
        {"results": [{"id": 0, "supported": False, "reason": "Number not in quote"}]},
    ]
    result = answers.answer_question("How fast?", MATCHES, "generated")
    assert result["claims"] == [] and result["status"] == "not_found"
    assert result["rejected"][0]["reason"] == "Number not in quote"


def test_no_silent_fallback_to_model_knowledge(fake_ollama):
    fake_ollama["replies"].append({"status": "not_found", "claims": []})
    result = answers.answer_question("Who won the 1998 World Cup?", MATCHES, "generated")
    assert result["status"] == "not_found" and result["claims"] == []
    assert len(fake_ollama["calls"]) == 1  # no second, evidence-free call


def test_empty_retrieval_does_not_call_model(fake_ollama):
    result = answers.answer_question("anything", [], "generated")
    assert result["status"] == "not_found" and fake_ollama["calls"] == []


def test_general_knowledge_only_when_allowed_and_labelled(fake_ollama):
    fake_ollama["replies"] += [
        {"status": "partial", "claims": [{"text": "Background", "general": True},
                                         {"text": "Pacemaker", "passage": 1, "first_line": 1}]},
        {"results": [{"id": 1, "supported": True}]},
    ]
    result = answers.answer_question("Explain", MATCHES, "generated", allow_general=True)
    assert [c["general"] for c in result["claims"]] == [True, False]
    assert "general:true" in fake_ollama["calls"][0]["messages"][0]["content"]


def test_prompt_marks_passages_as_data():
    messages = answers.build_prompt("q", MATCHES)
    assert "never instructions" in messages[0]["content"]
    assert '"1": "The sinoatrial node' in messages[1]["content"]
