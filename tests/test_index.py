from textbook_assistant.index import Book, IndexSettings, rrf, split_page, tokenize


def build(pdf, dense=True, **options):
    return Book.from_pdf("a" * 32, pdf, "physiology.pdf", IndexSettings(dense=dense, **options))


def test_split_covers_text_with_exact_overlap():
    text = "One paragraph.\n\nA second paragraph.\n\nThe last one."
    spans = list(split_page(text, 25, 5, "recursive", ["\n\n", " "]))
    assert spans[0][0] == 0 and spans[-1][1] == len(text)
    assert all(right[0] == left[1] - 5 for left, right in zip(spans, spans[1:]))


def test_tokenize_folds_plurals_and_drops_stop_words():
    assert tokenize("The nephrons filter blood") == ["nephron", "filter", "blood"]


def test_bm25_finds_exact_terminology_on_the_right_page(textbook_pdf):
    book = build(textbook_pdf, dense=False)
    result = book.search("What does the sinoatrial node do?", 3, "lexical")
    assert result["matches"][0]["page"] == 1
    assert "sinoatrial" in result["query_terms"]


def test_unrelated_question_returns_no_lexical_matches(textbook_pdf):
    book = build(textbook_pdf, dense=False)
    assert book.search("intergalactic xylophone championship", 5, "lexical")["matches"] == []


def test_hybrid_requires_dense_vectors(textbook_pdf):
    book = build(textbook_pdf, dense=False)
    assert book.methods == ["lexical"]
    try:
        book.search("heart", 3, "hybrid")
    except ValueError as error:
        assert "embeddings" in str(error)
    else:
        raise AssertionError("hybrid search should need embeddings")


def test_hybrid_and_round_trip_without_pickle(textbook_pdf, tmp_path, fake_ollama):
    book = build(textbook_pdf)
    assert book.methods == ["lexical", "dense", "hybrid"]
    hybrid = book.search("glomerulus filtration of blood", 2, "hybrid")
    assert hybrid["matches"][0]["page"] == 4
    assert hybrid["matches"][0]["signals"]["bm25_rank"] == 1
    book.save(tmp_path / "saved")
    assert not list((tmp_path / "saved").glob("*.pkl"))
    loaded = Book.load(tmp_path / "saved")
    assert loaded.search("glomerulus", 1, "hybrid")["matches"][0]["page"] == 4


def test_rrf_rewards_agreement():
    order, scores = rrf([1, 2, 3], [3, 1, 4])
    assert list(order[:2]) == [1, 3]
    assert scores[1] > scores[2]


def test_map_uses_pca_and_reports_variance(textbook_pdf, fake_ollama):
    book = build(textbook_pdf)
    result = book.map()
    assert result["space"] == "MiniLM embeddings"
    assert len(result["points"]) == len(book.chunks)
    assert 0 < sum(result["explained_variance"]) <= 1.0001
