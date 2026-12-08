"""Evaluate retrieval (and optionally answers) for one PDF from the command line.

    python -m scripts.evaluate textbook.pdf --cases cases.json --k 5 --methods lexical,hybrid
    python -m scripts.evaluate textbook.pdf --cases cases.json --answers generated

cases.json: [{"question": "...", "expected_pages": [12, 13]}, {"question": "...", "answerable": false}]
Semantic/hybrid methods and generated answers need Ollama running locally.
"""
import argparse
import json
from pathlib import Path

from textbook_assistant import evaluation
from textbook_assistant.index import Book, IndexSettings


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--cases", type=Path, required=True)
    parser.add_argument("--k", type=int, default=5)
    parser.add_argument("--methods", default="lexical,dense,hybrid")
    parser.add_argument("--size", type=int, default=700)
    parser.add_argument("--overlap", type=int, default=80)
    parser.add_argument("--strategy", default="recursive", choices=["recursive", "fixed", "parent-child"])
    parser.add_argument("--answers", choices=["extractive", "generated"])
    parser.add_argument("--out", type=Path, help="write the full JSON report here")
    args = parser.parse_args()

    methods = [m for m in args.methods.split(",") if m]
    dense = any(m != "lexical" for m in methods)
    book = Book.from_pdf("cli" + "0" * 29, args.pdf, args.pdf.name,
                         IndexSettings(size=args.size, overlap=args.overlap, strategy=args.strategy, dense=dense),
                         progress=lambda message, _: print("  " + message, end="\r", flush=True))
    print(f"\nIndexed {len(book.chunks):,} passages from {book.pages} pages.")
    cases = [evaluation.new_case(c["question"], c.get("expected_pages", []), c.get("answerable", True))
             for c in json.loads(args.cases.read_text())]
    report = {"retrieval": evaluation.retrieval_metrics(book, cases, methods, args.k)}
    print(f"\nRetrieval over {report['retrieval']['n']} answerable questions (k={args.k})")
    print(f"{'method':8} {'hit@k':>7} {'recall@k':>9} {'MRR':>6} {'ms':>7}")
    for method, row in report["retrieval"]["methods"].items():
        print(f"{method:8} {row['hit_at_k']:7.2f} {row['recall_at_k']:9.2f} {row['mrr']:6.2f} {row['latency_ms']:7.1f}")
    if args.answers:
        report["answers"] = evaluation.answer_metrics(book, cases, methods[-1], args.k, args.answers)
        print(f"\nAnswers ({args.answers}, {methods[-1]})")
        for key, value in report["answers"]["summary"].items():
            print(f"  {key:22} {value}")
    if args.out:
        args.out.write_text(json.dumps(report, indent=1))
        print(f"\nFull report: {args.out}")


if __name__ == "__main__":
    main()
