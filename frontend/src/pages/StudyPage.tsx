import { BookOpen, Cpu, History, Layers, Search, SearchCode } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnswerView } from '../components/AnswerView';
import { Empty, ErrorNote, PageHeader, PageLink, SignalLine, StatCard } from '../components/ui';
import { Magnetic, Segmented, Stagger } from '../components/motion';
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
      <PageHeader eyebrow="Study" title={book.name.replace(/\.pdf$/i, '')}>
        Ask a question. Every statement in the answer links to the exact sentence and page it came from.
      </PageHeader>
      <Stagger className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={BookOpen} label="Pages" value={book.pages.toLocaleString()} hint={`${book.text_pages.toLocaleString()} with selectable text`} />
        <StatCard icon={Layers} label="Passages" value={book.chunks.toLocaleString()} hint={`${book.options.size} chars · ${book.options.overlap} overlap`} />
        <StatCard icon={SearchCode} label="Search" value={book.methods.length === 1 ? 'Keywords' : 'Hybrid'} hint={book.embedding ? `${book.embedding.model} · ${book.embedding.dimensions}-d` : 'Keyword index only'} />
        <StatCard icon={Cpu} label="Engine" value={engine.kind === 'local' ? 'Local' : 'Browser'} tone={engine.kind === 'local' ? (canGenerate ? 'good' : 'warn') : undefined}
          hint={engine.kind === 'local' ? (canGenerate ? `${status?.ollama.answer_model} ready` : 'Answer model missing') : 'Exact sentences only'} />
      </Stagger>
      <form onSubmit={e => { e.preventDefault(); void ask(); }} className="panel p-4 sm:p-5 space-y-3 focus-within:shadow-[var(--shadow-lift)]">
        <label htmlFor="question" className="sr-only">Your question</label>
        <textarea id="question" rows={2} value={question} onChange={e => setQuestion(e.target.value)} maxLength={1200}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(); } }}
          placeholder={`Ask anything about ${book.name.replace(/\.pdf$/i, '')}`}
          className="w-full resize-none reading bg-transparent focus:outline-none placeholder:text-muted" />
        <div className="flex flex-wrap gap-3 items-center">
          <Segmented label="Answer style" value={mode} onChange={setMode} disabled={m => m === 'generated' && !canGenerate}
            options={[{ id: 'generated', label: 'Explained, with citations', title: canGenerate ? '' : 'Needs the local backend with the answer model installed' }, { id: 'extractive', label: 'Exact sentences' }]} />
          <span className="text-xs text-muted flex-1 min-w-[12rem]">{mode === 'generated' ? 'A local model explains using only your textbook. Unsupported statements are removed.' : 'Quotes the textbook sentences that match your question. No model.'}</span>
          <Magnetic><button className="btn btn-primary" disabled={answer.busy || question.trim().length < 2}><Search size={16} aria-hidden />{answer.busy ? 'Reading…' : 'Ask'}</button></Magnetic>
        </div>
      </form>

      <ErrorNote>{answer.error}</ErrorNote>
      {answer.busy && <p className="text-sm text-ink-soft flex items-center gap-2.5" role="status"><span className="size-4 rounded-full border-2 border-rule border-t-teal animate-spin shrink-0" aria-hidden />{mode === 'generated' ? 'Finding passages, writing and checking the answer. A 4B model on a laptop usually takes 20–90 seconds.' : 'Finding passages…'}</p>}

      {answer.data && !answer.busy && <div className="panel p-5 sm:p-6"><AnswerView answer={answer.data} bookId={book.id} /></div>}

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
          <h2 className="eyebrow flex items-center gap-1.5 mb-2.5"><History size={15} aria-hidden />Recent questions</h2>
          <ul className="flex flex-wrap gap-2">
            {history.map(h => <li key={h}><button className="btn text-left !font-normal !rounded-full" onClick={() => ask(h)}>{h}</button></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
