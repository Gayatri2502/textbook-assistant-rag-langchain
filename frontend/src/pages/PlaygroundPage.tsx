import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnswerView } from '../components/AnswerView';
import { Empty, ErrorNote, PageHeader, PageLink, SignalLine } from '../components/ui';
import { Segmented } from '../components/motion';
import { AnimatePresence, motion } from 'motion/react';
import { useApp, useAsync } from '../lib/store';
import type { Answer, AnswerSettings, Chunk, MapData, Method, SearchResult } from '../lib/types';

const TABS = [
  { id: 'compare', label: 'Compare search methods' },
  { id: 'map', label: 'Passage map' },
  { id: 'passages', label: 'Passages' },
  { id: 'answer', label: 'Answer lab' },
] as const;
const METHOD_NAMES: Record<Method, string> = { lexical: 'Keywords (BM25)', dense: 'Meaning (MiniLM)', hybrid: 'Hybrid (RRF)' };

export function PlaygroundPage() {
  const { book } = useApp();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('compare');
  if (!book) return <Empty title="Add a textbook to explore its index" action={<Link className="btn btn-primary" to="/library">Add a textbook</Link>} />;
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Playground" title="Inspect and tune the index">
        {book.chunks.toLocaleString()} passages from {book.text_pages} pages with text
        {book.embedding ? `, ${book.embedding.dimensions}-dimension ${book.embedding.model} vectors` : ', keyword index only'}.
      </PageHeader>
      <div className="overflow-x-auto -mx-1 px-1"><Segmented role="tablist" label="Playground tools" value={tab} onChange={setTab} options={TABS.map(t => ({ id: t.id, label: t.label }))} /></div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ type: 'spring', stiffness: 250, damping: 25 }}>
          {tab === 'compare' && <Compare />}
          {tab === 'map' && <PassageMap />}
          {tab === 'passages' && <Passages />}
          {tab === 'answer' && <AnswerLab />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Compare() {
  const { book, engine } = useApp();
  const [question, setQuestion] = useState('');
  const [k, setK] = useState(5);
  const results = useAsync<Record<string, SearchResult>>();
  const pagesBy = (r: SearchResult) => new Set(r.matches.map(m => m.page));
  const data = results.data;
  const shared = data ? Object.values(data).map(pagesBy).reduce((a, b) => new Set([...a].filter(x => b.has(x)))) : new Set<number>();
  return (
    <div className="space-y-4">
      <form className="panel p-4 flex flex-wrap gap-3 items-end" onSubmit={e => { e.preventDefault(); void results.run(() => engine.compare(book!.id, question, k)); }}>
        <label className="flex-1 min-w-64"><span className="label">Question</span><input className="field" value={question} onChange={e => setQuestion(e.target.value)} placeholder="Try a paraphrase, an abbreviation, or an exact term" /></label>
        <label className="w-28"><span className="label">Passages (k)</span><input className="field num" type="number" min={1} max={20} value={k} onChange={e => setK(+e.target.value)} /></label>
        <button className="btn btn-primary" disabled={results.busy || question.length < 2}>{results.busy ? 'Searching…' : 'Compare'}</button>
      </form>
      <ErrorNote>{results.error}</ErrorNote>
      {book!.methods.length === 1 && <p className="text-sm text-ink-soft">This book has a keyword index only. Re-index with “Search by meaning” on to compare methods.</p>}
      {data && (
        <div className={`grid gap-4 ${Object.keys(data).length > 1 ? 'lg:grid-cols-3' : ''}`}>
          {Object.entries(data).map(([method, r]) => (
            <motion.section key={method} className="panel lift p-4 min-w-0" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 250, damping: 25, delay: Object.keys(data).indexOf(method) * 0.06 }}>
              <h2 className="font-semibold">{METHOD_NAMES[method as Method]}</h2>
              <p className="text-xs text-muted mb-3 num">{r.latency_ms} ms · {r.matches.length} found{r.unknown_terms.length ? ` · not in book: ${r.unknown_terms.join(', ')}` : ''}</p>
              <ol className="space-y-3">
                {r.matches.map((m, i) => (
                  <li key={m.id} className="border-t border-rule pt-2.5">
                    <div className="flex justify-between gap-2"><span className="text-sm font-semibold num">#{i + 1}{shared.has(m.page) && <span className="ml-2 text-xs font-normal marker-soft">found by all</span>}</span><PageLink bookId={book!.id} page={m.page} /></div>
                    <SignalLine match={m} label={r.score_label} />
                    <p className="font-serif text-sm text-ink-soft line-clamp-3 mt-1">{m.text}</p>
                  </li>
                ))}
              </ol>
            </motion.section>
          ))}
        </div>
      )}
    </div>
  );
}

function PassageMap() {
  const { book, engine } = useApp();
  const map = useAsync<MapData>();
  const [question, setQuestion] = useState('');
  const search = useAsync<SearchResult>();
  const [hover, setHover] = useState<MapData['points'][number] | null>(null);
  useEffect(() => { void map.run(() => engine.map(book!.id)); }, [book?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const bounds = useMemo(() => {
    const pts = [...(map.data?.points ?? []), ...(search.data?.query_point ? [{ x: search.data.query_point[0], y: search.data.query_point[1] }] : [])];
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }, [map.data, search.data]);
  const sx = (x: number) => 20 + ((x - bounds.x0) / (bounds.x1 - bounds.x0 || 1)) * 560;
  const sy = (y: number) => 380 - ((y - bounds.y0) / (bounds.y1 - bounds.y0 || 1)) * 360;
  const hits = new Set(search.data?.matches.map(m => m.id));
  const maxPage = book!.pages;
  return (
    <div className="grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-5">
      <div className="panel p-4">
        <ErrorNote>{map.error}</ErrorNote>
        {map.data && (<>
          <svg viewBox="0 0 600 400" className="w-full h-auto" role="img" aria-label={`Map of ${map.data.points.length} sampled passages`}>
            {map.data.points.map(p => (
              <circle key={p.id} cx={sx(p.x)} cy={sy(p.y)} r={hits.has(p.id) ? 6 : 3.5} tabIndex={0}
                fill={hits.has(p.id) ? 'var(--highlight)' : `hsl(${205 + (p.page / maxPage) * 30} 75% ${38 + (p.page / maxPage) * 32}% / 0.85)`}
                stroke={hits.has(p.id) ? 'var(--ink)' : 'none'} onMouseEnter={() => setHover(p)} onFocus={() => setHover(p)} />
            ))}
            {search.data?.query_point && (() => {
              const qx = sx(search.data.query_point[0]), qy = sy(search.data.query_point[1]);
              return <g>{map.data!.points.filter(p => hits.has(p.id)).map(p => <line key={p.id} x1={qx} y1={qy} x2={sx(p.x)} y2={sy(p.y)} stroke="var(--ink-soft)" strokeDasharray="3 3" strokeWidth={1} />)}
                <rect x={qx - 6} y={qy - 6} width={12} height={12} fill="var(--danger)" transform={`rotate(45 ${qx} ${qy})`} /></g>;
            })()}
          </svg>
          <p className="text-xs text-muted mt-2">Two main directions of {map.data.space} (PCA, {Math.round(map.data.explained_variance.reduce((a, b) => a + b, 0) * 100)}% of variation shown). Colour runs from early pages (dark) to late pages (light). Nearby dots discuss similar things; distances are approximate because most of the vector is hidden in 2D.</p>
        </>)}
      </div>
      <div className="space-y-4">
        <form className="panel p-4 space-y-3" onSubmit={e => { e.preventDefault(); void search.run(() => engine.search(book!.id, question, 5, undefined, true)); }}>
          <label className="block"><span className="label">Place a question on the map</span><input className="field" value={question} onChange={e => setQuestion(e.target.value)} /></label>
          <button className="btn" disabled={search.busy || question.length < 2}>Show nearest passages</button>
        </form>
        <ErrorNote>{search.error}</ErrorNote>
        {search.data && !search.data.query_point && <p className="text-sm text-ink-soft">Matches are marked in yellow. The question itself can be placed only when the book has meaning vectors.</p>}
        {hover && <div className="panel p-3"><div className="flex justify-between mb-1"><span className="text-sm font-semibold">Passage {hover.id}</span><PageLink bookId={book!.id} page={hover.page} /></div><p className="font-serif text-sm text-ink-soft">{hover.text}…</p></div>}
      </div>
    </div>
  );
}

function Passages() {
  const { book, engine } = useApp();
  const [page, setPage] = useState<number | ''>('');
  const [offset, setOffset] = useState(0);
  const data = useAsync<{ total: number; chunks: Chunk[] }>();
  useEffect(() => { void data.run(() => engine.chunks(book!.id, offset, 20, page || undefined)); }, [book?.id, page, offset]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-3">
      <div className="panel p-4 flex flex-wrap gap-3 items-end">
        <label className="w-40"><span className="label">Filter by page</span><input className="field num" type="number" min={1} max={book!.pages} value={page} onChange={e => { setOffset(0); setPage(e.target.value ? +e.target.value : ''); }} /></label>
        <p className="text-sm text-muted num pb-2">{data.data?.total.toLocaleString()} passages · split “{book!.options.strategy}”, {book!.options.size} characters, {book!.options.overlap} overlap</p>
      </div>
      <ol className="space-y-2">
        {data.data?.chunks.map(c => (
          <li key={c.id} className="panel lift p-4">
            <div className="flex justify-between text-sm mb-1"><span className="font-semibold num">Passage {c.id} · {c.text.length} characters</span><PageLink bookId={book!.id} page={c.page} /></div>
            <p className="font-serif text-sm text-ink-soft whitespace-pre-line">{c.text}</p>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <button className="btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}>Previous</button>
        <button className="btn" disabled={!data.data || offset + 20 >= data.data.total} onClick={() => setOffset(offset + 20)}>Next</button>
      </div>
    </div>
  );
}

function AnswerLab() {
  const { book, engine, status } = useApp();
  const canGenerate = engine.kind === 'local' && !!status?.ollama.answer_ready;
  const [question, setQuestion] = useState('');
  const [s, setS] = useState<AnswerSettings>({ method: book!.default_method, k: 6, mode: canGenerate ? 'generated' : 'extractive', temperature: 0.1, max_tokens: 1500, allow_general: false, verify: true });
  const answer = useAsync<Answer>();
  const prompt = useAsync<{ messages: { role: string; content: string }[]; approx_tokens: number } | null>();
  const set = (patch: Partial<AnswerSettings>) => setS({ ...s, ...patch });
  return (
    <div className="grid lg:grid-cols-[300px_minmax(0,1fr)] gap-6">
      <div className="panel p-4 space-y-4 self-start">
        <label className="block"><span className="label">Question</span><textarea className="field" rows={3} value={question} onChange={e => setQuestion(e.target.value)} /></label>
        <label className="block"><span className="label">Search method</span>
          <select className="field" value={s.method} onChange={e => set({ method: e.target.value as Method })}>{book!.methods.map(m => <option key={m} value={m}>{METHOD_NAMES[m]}</option>)}</select></label>
        <label className="block"><span className="label">Passages given to the model: {s.k}</span><input type="range" min={1} max={12} value={s.k} onChange={e => set({ k: +e.target.value })} className="w-full accent-teal" /></label>
        <label className="block"><span className="label">Answer style</span>
          <select className="field" value={s.mode} onChange={e => set({ mode: e.target.value as AnswerSettings['mode'] })}>
            <option value="generated" disabled={!canGenerate}>Explained (local model)</option><option value="extractive">Exact sentences</option></select></label>
        {s.mode === 'generated' && (<>
          <label className="block"><span className="label">Temperature: {s.temperature}</span><input type="range" min={0} max={1} step={0.1} value={s.temperature} onChange={e => set({ temperature: +e.target.value })} className="w-full accent-teal" /></label>
          <label className="block"><span className="label">Max answer tokens</span><input className="field num" type="number" min={200} max={8192} step={100} value={s.max_tokens} onChange={e => set({ max_tokens: +e.target.value })} /></label>
          <label className="flex gap-2 text-sm"><input type="checkbox" className="accent-teal" checked={s.verify} onChange={e => set({ verify: e.target.checked })} />Check each citation with a second model pass</label>
          <label className="flex gap-2 text-sm"><input type="checkbox" className="accent-teal" checked={s.allow_general} onChange={e => set({ allow_general: e.target.checked })} />Allow uncited general knowledge (labelled)</label>
        </>)}
        <div className="flex gap-2">
          <button className="btn btn-primary" disabled={answer.busy || question.length < 2} onClick={() => answer.run(() => engine.answer(book!.id, question, s))}>{answer.busy ? 'Running…' : 'Run'}</button>
          {engine.kind === 'local' && <button className="btn" disabled={question.length < 2} onClick={() => prompt.run(() => engine.prompt(book!.id, question, s))}>Show prompt</button>}
        </div>
      </div>
      <div className="min-w-0 space-y-5">
        <ErrorNote>{answer.error || prompt.error}</ErrorNote>
        {answer.data && (<div className="panel p-5 space-y-5">
          <div className="flex flex-wrap gap-2 text-sm num">
            <span className="chip"><strong className="text-ink">{answer.data.claims.filter(c => !c.general).length}</strong> cited statements</span>
            <span className="chip"><strong className="text-ink">{answer.data.rejected.length}</strong> removed</span>
            {Object.entries(answer.data.timings).map(([k, v]) => <span key={k} className="chip">{k.replace('_s', '')} <strong className="text-ink">{v}s</strong></span>)}
          </div>
          <AnswerView answer={answer.data} bookId={book!.id} />
        </div>)}
        {prompt.data && (
          <details open className="panel p-4">
            <summary className="cursor-pointer font-semibold text-sm">Prompt sent to the model · about {prompt.data.approx_tokens.toLocaleString()} tokens</summary>
            {prompt.data.messages.map((m, i) => (<div key={i} className="mt-3"><p className="text-xs font-bold text-ink-soft">{m.role}</p>
              <pre className="text-xs whitespace-pre-wrap bg-paper border border-rule rounded-xl p-3 max-h-80 overflow-auto">{m.role === 'user' ? JSON.stringify(JSON.parse(m.content), null, 1) : m.content}</pre></div>))}
          </details>
        )}
      </div>
    </div>
  );
}
