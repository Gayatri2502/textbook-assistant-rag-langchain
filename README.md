# Textbook Assistant · RAG + LangChain

**Ask your textbook a question and get an answer where every statement points to the exact sentence and page it came from.**

Textbook Assistant indexes a PDF textbook, finds the passages that answer a question, and writes an explanation with a local model (Ollama). Code then checks every citation. Statements the source does not support are removed, not softened. If the book does not answer the question, the app says so instead of falling back to the model's own memory.

It was built for medical students, where an answer that sounds right but has no source is worse than no answer. It works with any English textbook that has selectable text.

![Study view: an answer with numbered citations, and the source passages with the quoted sentences highlighted](docs/screenshots/study.png)

<sub>Screenshots use a small original sample PDF and Exact-sentences mode (no model), captured from the real app.</sub>

## What you can do

| Area | What it is for |
| --- | --- |
| **Study** | Ask questions. Choose *Explained, with citations* (local model) or *Exact sentences* (no model). Click a citation to see the highlighted source sentence and open the PDF at that page. Recent questions are kept per book. |
| **Library** | Add, switch between, and delete textbooks. Indexes are saved on disk and reload instantly. |
| **Playground** | Compare keyword, meaning and hybrid search side by side, see a 2-D map of the passages with your question placed on it, browse passages, and run the answer pipeline with your own settings. *Show prompt* displays exactly what the model receives. |
| **Evaluate** | Build a test set of questions with known answer pages (or have the model write some), then measure search accuracy (hit@k, recall@k, MRR) and answer quality (citations on target, support verified, statements removed, correct "not in the book" responses). Runs are saved so you can compare settings. |

![Playground: three search methods compared on one question](docs/screenshots/playground-compare.png)

## How an answer is made

```mermaid
flowchart LR
  Q[Question] --> R[Retrieve<br/>BM25 + MiniLM, fused with RRF]
  R --> W[Widen<br/>add nearby sentences on the same page]
  W --> G[Generate<br/>passages split into numbered lines]
  G --> C[Resolve citations in code<br/>passage + line range → exact text]
  C --> V[Verify support<br/>one batched model check]
  V --> A[Answer with highlighted sources]
  C -. unknown passage or line .-> X[Removed]
  V -. not supported .-> X
```

The three steps `retrieve → widen → answer` are a LangChain LCEL chain (`textbook_assistant/chain.py`), so the same pipeline serves the app (`invoke`) and the evaluation runner.

**The accuracy rules** (enforced in `textbook_assistant/answers.py`, covered by tests):

1. The model never types a quote. It cites a passage number and a line range, and Python looks up the exact text, so a fabricated quote is impossible.
2. Citations to passages that were not retrieved, or to lines that do not exist, are removed.
3. A second, batched model call checks each remaining quote against its statement. Unsupported statements are removed and shown, struck through, under the answer.
4. If nothing survives, the answer is "not found". There is no silent second call without evidence.
5. General knowledge is off by default. When you turn it on in the Playground, each uncited paragraph is labelled.

**Search.** BM25 handles exact terminology ("sinoatrial node"). MiniLM embeddings (`all-minilm` in Ollama) find passages that use different words. Hybrid search merges the two rankings with Reciprocal Rank Fusion, which compares ranks, not raw scores, so neither score scale dominates. The browser demo uses the same MiniLM model (transformers.js) and a TypeScript port of the same BM25, RRF and sentence logic, with matching unit tests.

## Run it on your computer

Requirements: Python 3.10+, Node.js 20+ (once, to build the interface), and [Ollama](https://ollama.com).

```bash
ollama pull nemotron-3-nano:4b   # writes explanations
ollama pull all-minilm           # search by meaning (optional but recommended)
./run.sh                         # builds the interface once, then serves everything
```

Open <http://127.0.0.1:8001>. Your library is stored in `.textbooks/` (JSON + NumPy files; nothing is unpickled).

| Setting | Environment variable | Default |
| --- | --- | --- |
| Answer model | `TEXTBOOK_ANSWER_MODEL` | `nemotron-3-nano:4b` |
| Embedding model | `TEXTBOOK_EMBED_MODEL` | `all-minilm` |
| Ollama address | `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` |
| Library folder | `TEXTBOOK_LIBRARY` | `.textbooks` |
| Allowed web origins | `TEXTBOOK_ALLOWED_ORIGINS` | localhost + the hosted site |

For interface development, run `uvicorn textbook_assistant.app:app --port 8001` and `npm run dev` in `frontend/` (Vite proxies `/api`).

## The hosted demo

[textbook-assistant-rag-langchain.vercel.app](https://textbook-assistant-rag-langchain.vercel.app/) is the same interface, built as static files. Without a backend it runs **entirely in your browser**: pdf.js extracts text, MiniLM embeds passages, and a LangChain runnable searches them. Nothing is uploaded. It supports indexing, all three search methods, exact-sentence answers and search evaluation. Explained answers and saved libraries need the local backend; you can point the hosted page at it in Settings.

## Measuring accuracy

![Evaluate: search accuracy per question](docs/screenshots/evaluate-search.png)

On the Evaluate page, or from the command line:

```bash
python -m scripts.evaluate my-textbook.pdf --cases cases.json --k 5 --methods lexical,dense,hybrid
python -m scripts.evaluate my-textbook.pdf --cases cases.json --answers generated --out report.json
```

`cases.json` is a list like `[{"question": "What sets the heart's pace?", "expected_pages": [412]}, {"question": "Who won the 1998 World Cup?", "answerable": false}]`.

Ways to read the numbers honestly:

- With fewer than about 20 questions, differences of a few points are noise.
- Model-written questions reuse the passage's wording, which flatters keyword search. Add paraphrased questions of your own.
- "Citations on target" uses page numbers, so a correct citation on a neighbouring page counts as a miss.
- Include unanswerable questions. Declining correctly matters as much as answering.

## Tests

```bash
pip install -r requirements-dev.txt && pytest -q            # 20 backend tests, fake Ollama
cd frontend && npm ci && npm run typecheck && npm test      # TypeScript parity tests
```

The backend tests build a real multi-page PDF and cover chunking, BM25 and hybrid ranking, persistence without pickle, citation resolution, the verifier, the no-fallback rule, the API flow, evaluation metrics, path-traversal and cross-origin protection.

## Limits

- Text-based PDFs only; scanned pages need OCR first. Tables and figures are read as plain text.
- A 4B model on a laptop takes roughly 20–90 seconds per explained answer and can still misread a passage. The citations are there so you can check.
- The support verifier is the same small model, so it can miss subtle errors. Treat a "support checked" mark as a filter, not proof.
- This is a study aid, not a clinical reference.

## Project layout

```
textbook_assistant/   FastAPI app, index (BM25 + dense), answers, LCEL chain, evaluation, Ollama client
frontend/             React + Vite + Tailwind app (Study, Library, Playground, Evaluate) and the browser engine
scripts/evaluate.py   command-line evaluation
tests/                pytest suite with a generated textbook PDF
```
