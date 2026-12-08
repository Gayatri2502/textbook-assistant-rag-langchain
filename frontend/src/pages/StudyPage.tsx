import { History, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnswerView } from '../components/AnswerView';
import { Empty, ErrorNote, PageLink, SignalLine } from '../components/ui';
import { useApp, useAsync } from '../lib/store';
import type { Answer, AnswerMode } from '../lib/types';

export function StudyPage() {
  const { book, engine, status } = useApp();
  const [question, setQuestion] = useState('');
  const canGenerate = engine.kind === 'local' && !!status?.ollama.answer_ready;
  const [mode, setMode] = useState<AnswerMode>(canGenerate ? 'generated' : 'extractive');
  const answer = useAsync<Answer>();
  const historyKey = book ? `textbook:history:${book.id}` : '';
  const [history, setHistory] = useState<string[]>([]);

  useEffect(() => { setMode(canGenerate ? 'generated' : 'extractive'); }, [canGenerate]);
  useEffect(() => {
    answer.set(null);
    try { setHistory(historyKey ? JSON.parse(localStorage.getItem(historyKey) ?? '[]') : []); } catch { setHistory([]); }
  }, [historyKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!book) {
    return <Empty title="Add a textbook to start studying" action={<Link className="btn btn-primary" to="/library">Add a textbook</Link>}>
      Questions are answered only from your textbook, with the exact sentence and page for every statement.
    </Empty>;
  }

  async function ask(q = question) {
    if (q.trim().length < 2 || !book) return;
    setQuestion(q);
    const next = [q, ...history.filter(h => h !== q)].slice(0, 12);
    setHistory(next);
    localStorage.setItem(historyKey, JSON.stringify(next));
    await answer.run(() => engine.answer(book.id, q, { k: 5, mode, temperature: 0.1, max_tokens: 1500, allow_general: false, verify: true }));
  }

  return (
    <div className="space-y-6">
      <form onSubmit={e => { e.preventDefault(); void ask(); }} className="panel p-4 space-y-3">
        <label htmlFor="question" className="sr-only">Your question</label>
        <textarea id="question" rows={2} value={question} onChange={e => setQuestion(e.target.value)} maxLength={1200}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(); } }}
          placeholder={`Ask anything about ${book.name.replace(/\.pdf$/i, '')}`}
          className="w-full resize-none reading bg-transparent focus:outline-none placeholder:text-muted" />
        <div className="flex flex-wrap gap-3 items-center">
          <div className="seg" role="group" aria-label="Answer style">
            <button type="button" aria-pressed={mode === 'generated'} disabled={!canGenerate} onClick={() => setMode('generated')}
              title={canGenerate ? '' : 'Needs the local backend with the answer model installed'}>Explained, with citations</button>
            <button type="button" aria-pressed={mode === 'extractive'} onClick={() => setMode('extractive')}>Exact sentences</button>
          </div>
          <span className="text-xs text-muted flex-1 min-w-[12rem]">{mode === 'generated' ? 'A local model explains using only your textbook. Unsupported statements are removed.' : 'Quotes the textbook sentences that match your question. No model.'}</span>
          <button className="btn btn-primary" disabled={answer.busy || question.trim().length < 2}><Search size={16} aria-hidden />{answer.busy ? 'Reading…' : 'Ask'}</button>
        </div>
      </form>

      <ErrorNote>{answer.error}</ErrorNote>
      {answer.busy && <p className="text-sm text-ink-soft" role="status">{mode === 'generated' ? 'Finding passages, writing and checking the answer. A 4B model on a laptop usually takes 20–90 seconds.' : 'Finding passages…'}</p>}

      {answer.data && !answer.busy && <AnswerView answer={answer.data} bookId={book.id} />}

      {answer.data && !answer.busy && (
        <details className="panel p-4">
          <summary className="cursor-pointer font-semibold text-sm">All {answer.data.passages.length} passages that were read</summary>
          <ol className="mt-3 space-y-3">
            {answer.data.passages.map((p, i) => (
              <li key={i} className="border-t border-rule pt-3 first:border-0 first:pt-0">
                <div className="flex justify-between gap-3 mb-1"><SignalLine match={p} label="Score" /><PageLink bookId={book.id} page={p.page} /></div>
                <p className="font-serif text-sm text-ink-soft line-clamp-4">{p.excerpt}</p>
              </li>
            ))}
          </ol>
        </details>
      )}

      {!answer.data && !answer.busy && !!history.length && (
        <section>
          <h2 className="text-sm font-semibold text-ink-soft flex items-center gap-1.5 mb-2"><History size={15} aria-hidden />Recent questions</h2>
          <ul className="flex flex-wrap gap-2">
            {history.map(h => <li key={h}><button className="btn text-left !font-normal" onClick={() => ask(h)}>{h}</button></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
