import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, ErrorNote, Metric, PageHeader, ProgressBar, pct } from '../components/ui';
import { Segmented } from '../components/motion';
import { motion } from 'motion/react';
import { useApp } from '../lib/store';
import type { AnswerReport, EvalCase, EvalRun, Method, RetrievalReport } from '../lib/types';

const METHOD_NAMES: Record<string, string> = { lexical: 'Keywords', dense: 'Meaning', hybrid: 'Hybrid' };
const newCase = (): EvalCase => ({ id: Math.random().toString(16).slice(2, 12), question: '', expected_pages: [], answerable: true, source: 'manual' });

export function EvaluatePage() {
  const { book, engine, status } = useApp();
  const [cases, setCases] = useState<EvalCase[]>([]);
  const [runs, setRuns] = useState<EvalRun[]>([]);
  const [selected, setSelected] = useState<EvalRun | null>(null);
  const [k, setK] = useState(5);
  const [dirty, setDirty] = useState(false);
  const [progress, setProgress] = useState<{ message: string; value: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const modelReady = engine.kind === 'local' && !!status?.ollama.answer_ready;

  useEffect(() => {
    if (!book) return;
    void engine.cases(book.id).then(setCases).catch(e => setError(e.message));
    void engine.runs(book.id).then(r => { setRuns(r); setSelected(r[0] ?? null); }).catch(() => undefined);
    setDirty(false);
  }, [book?.id, engine]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!book) return <Empty title="Add a textbook to measure accuracy" action={<Link className="btn btn-primary" to="/library">Add a textbook</Link>} />;

  const update = (i: number, patch: Partial<EvalCase>) => { setCases(cases.map((c, j) => (j === i ? { ...c, ...patch } : c))); setDirty(true); };
  async function task(work: () => Promise<void>) {
    setError(null);
    setProgress({ message: 'Starting…', value: 0 });
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setProgress(null); }
  }
  const save = () => task(async () => { setCases(await engine.saveCases(book.id, cases.filter(c => c.question.trim().length > 1))); setDirty(false); });
  const generate = () => task(async () => { if (dirty) await engine.saveCases(book.id, cases); setCases(await engine.generateCases(book.id, 10, (m, v) => setProgress({ message: m, value: v }))); setDirty(false); });
  const evaluate = (kind: 'retrieval' | 'answer', mode: 'extractive' | 'generated' = 'extractive') => task(async () => {
    if (dirty) { setCases(await engine.saveCases(book.id, cases)); setDirty(false); }
    const run = await engine.runEval(book.id, { kind, methods: kind === 'retrieval' ? book.methods : [book.default_method], k, mode }, (m, v) => setProgress({ message: m, value: v }));
    setRuns([run, ...runs]); setSelected(run);
  });
  const usable = cases.filter(c => c.question.trim().length > 1);
  const answerable = usable.filter(c => c.answerable && c.expected_pages.length);

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Evaluate" title="Measure accuracy">
        Write questions whose answer pages you know, then measure how often search finds those pages and whether answers cite them. Include a few questions the book cannot answer to check that the assistant says so.
      </PageHeader>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold mr-auto">Test questions <span className="text-muted font-normal num">({answerable.length} with known pages, {usable.length - answerable.length} unanswerable)</span></h2>
          <button className="btn" onClick={() => { setCases([...cases, newCase()]); setDirty(true); }}><Plus size={16} aria-hidden />Add question</button>
          <button className="btn" disabled={!modelReady || !!progress} onClick={generate} title={modelReady ? '' : 'Needs the local model'}><Sparkles size={16} aria-hidden />Write 10 with the model</button>
          <button className="btn btn-primary" disabled={!dirty || !!progress} onClick={save}>Save questions</button>
        </div>
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-ink-soft"><tr className="border-b border-rule"><th className="p-3 font-semibold">Question</th><th className="p-3 font-semibold w-40">Answer on pages</th><th className="p-3 font-semibold w-32">Answerable</th><th className="w-10" /></tr></thead>
            <tbody>
              {cases.map((c, i) => (
                <tr key={c.id} className="border-b border-rule last:border-0 align-top">
                  <td className="p-2"><input className="field" aria-label="Question" value={c.question} onChange={e => update(i, { question: e.target.value })} placeholder="e.g. What sets the pace of the heartbeat?" />
                    {c.source === 'synthetic' && <span className="text-xs text-muted">Written by the model from page {c.expected_pages[0]}</span>}</td>
                  <td className="p-2"><input className="field num" aria-label="Expected pages" value={c.expected_pages.join(', ')} disabled={!c.answerable} placeholder="12, 13"
                    onChange={e => update(i, { expected_pages: e.target.value.split(/[,\s]+/).map(Number).filter(n => Number.isInteger(n) && n > 0) })} /></td>
                  <td className="p-2"><label className="flex items-center gap-2 pt-2"><input type="checkbox" className="accent-teal" checked={c.answerable} onChange={e => update(i, { answerable: e.target.checked, expected_pages: e.target.checked ? c.expected_pages : [] })} />{c.answerable ? 'Yes' : 'No'}</label></td>
                  <td className="p-2"><button className="btn btn-quiet !p-2 text-pencil" aria-label="Remove question" onClick={() => { setCases(cases.filter((_, j) => j !== i)); setDirty(true); }}><Trash2 size={15} /></button></td>
                </tr>
              ))}
              {!cases.length && <tr><td colSpan={4} className="p-6 text-center text-muted">No test questions yet. Add a few you can check against the book.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted max-w-prose">Model-written questions tend to reuse the passage’s wording, which flatters keyword search. Add your own paraphrased questions for a fair comparison.</p>
      </section>

      <section className="panel p-5 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="w-36"><span className="label">Top passages (k)</span><input className="field num" type="number" min={1} max={20} value={k} onChange={e => setK(+e.target.value)} /></label>
          <button className="btn btn-primary" disabled={!answerable.length || !!progress} onClick={() => evaluate('retrieval')}>Measure search</button>
          <button className="btn" disabled={!usable.length || !!progress || engine.kind !== 'local'} onClick={() => evaluate('answer', 'extractive')}>Measure exact-sentence answers</button>
          <button className="btn" disabled={!usable.length || !!progress || !modelReady} onClick={() => evaluate('answer', 'generated')}>Measure explained answers</button>
        </div>
        {engine.kind !== 'local' && <p className="text-sm text-ink-soft">The browser demo measures search only. Answer measurements run with the local backend.</p>}
        {progress && <ProgressBar message={progress.message} value={progress.value} />}
        <ErrorNote>{error}</ErrorNote>
      </section>

      {selected && (selected.kind === 'retrieval' ? <RetrievalResult run={selected} /> : <AnswerResult run={selected} />)}

      {runs.length > 1 && (
        <section>
          <h2 className="text-lg font-semibold mb-3">Earlier runs</h2>
          <ul className="panel overflow-hidden divide-y divide-rule text-sm">
            {runs.map(r => (
              <li key={r.id}><button className={`w-full text-left px-4 py-2.5 flex flex-wrap gap-x-4 ${selected?.id === r.id ? 'bg-teal-wash' : 'hover:bg-paper'}`} onClick={() => setSelected(r)}>
                <span className="font-semibold w-48">{new Date(r.created_at * 1000).toLocaleString()}</span>
                <span className="w-44">{r.kind === 'retrieval' ? 'Search' : `Answers (${r.config.mode === 'generated' ? 'explained' : 'exact'})`}, k={r.config.k}</span>
                <span className="text-muted num">{r.kind === 'retrieval' ? Object.entries((r.result as RetrievalReport).methods).map(([m, v]) => `${METHOD_NAMES[m]} ${pct(v.hit_at_k)}`).join(' · ')
                  : `answered ${pct((r.result as AnswerReport).summary.answered_rate)} · citations on target ${pct((r.result as AnswerReport).summary.citation_precision)}`}</span>
                {r.config.index && <span className="text-muted ml-auto num">{r.config.index.size}/{r.config.index.overlap} {r.config.index.strategy}</span>}
              </button></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function RetrievalResult({ run }: { run: EvalRun }) {
  const r = run.result as RetrievalReport;
  const methods = Object.entries(r.methods) as [Method, RetrievalReport['methods'][string]][];
  const best = methods.reduce((a, b) => (b[1].mrr > a[1].mrr ? b : a))[0];
  const [show, setShow] = useState<string>(best);
  const rows = r.methods[show]?.cases ?? [];
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">Search accuracy · {r.n} questions · top {r.k}</h2>
      <div className="panel p-5 space-y-5">
        {(['hit_at_k', 'recall_at_k', 'mrr'] as const).map(metric => (
          <div key={metric}>
            <p className="text-sm font-semibold mb-1.5">{{ hit_at_k: `Found a right page in the top ${r.k}`, recall_at_k: 'Share of right pages found', mrr: 'How high the first right page ranks (MRR)' }[metric]}</p>
            <div className="space-y-1.5">
              {methods.map(([m, v]) => (
                <div key={m} className="grid grid-cols-[110px_1fr_52px] items-center gap-3 text-sm">
                  <span>{METHOD_NAMES[m]}</span>
                  <div className="h-2.5 bg-paper rounded-full overflow-hidden"><motion.div className={`h-full rounded-full ${m === best ? 'bg-teal' : 'bg-ink-soft/50'}`} initial={{ width: 0 }} animate={{ width: `${v[metric] * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 22 }} /></div>
                  <span className="num text-right font-semibold">{metric === 'mrr' ? v[metric].toFixed(2) : pct(v[metric])}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
        <p className="text-xs text-muted num">Average search time: {methods.map(([m, v]) => `${METHOD_NAMES[m]} ${v.latency_ms.toFixed(0)} ms`).join(', ')}. With under 20 questions, differences of a few points are noise.</p>
      </div>
      <div className="flex items-center gap-3">
        <h3 className="font-semibold">Question by question</h3>
        <Segmented label="Search method" value={show} onChange={setShow} options={methods.map(([m]) => ({ id: m as string, label: METHOD_NAMES[m] }))} />
      </div>
      <div className="panel overflow-x-auto">
        <table className="w-full text-sm num">
          <thead className="text-left text-ink-soft"><tr className="border-b border-rule"><th className="p-3">Question</th><th className="p-3">Right pages</th><th className="p-3">Pages found, in order</th><th className="p-3">Rank</th></tr></thead>
          <tbody>{rows.map(c => (
            <tr key={c.case} className="border-b border-rule last:border-0">
              <td className="p-3 max-w-md">{c.question}</td><td className="p-3">{c.expected.join(', ')}</td>
              <td className="p-3">{c.retrieved.map((p, i) => <span key={i}><span className={c.expected.includes(p) ? 'marker font-semibold' : 'text-muted'}>{p}</span>{i < c.retrieved.length - 1 ? ', ' : ''}</span>)}{!c.retrieved.length && <span className="text-pencil">nothing</span>}</td>
              <td className={`p-3 font-semibold ${c.hit ? 'text-pass' : 'text-pencil'}`}>{c.rank ?? 'missed'}</td>
            </tr>))}</tbody>
        </table>
      </div>
    </section>
  );
}

function AnswerResult({ run }: { run: EvalRun }) {
  const r = run.result as AnswerReport;
  const s = r.summary;
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">{r.mode === 'generated' ? 'Explained' : 'Exact-sentence'} answers · {r.n} questions · {METHOD_NAMES[r.method]} search</h2>
      <div className="panel p-2 grid sm:grid-cols-2 lg:grid-cols-5">
        <Metric label="Answered" value={pct(s.answered_rate)} hint="Answerable questions that got at least one cited statement" />
        <Metric label="Citations on target" value={pct(s.citation_precision)} hint="Cited pages that are among the right pages" tone={(s.citation_precision ?? 1) < 0.7 ? 'bad' : undefined} />
        <Metric label="Support checked" value={pct(s.grounded_rate)} hint={r.mode === 'generated' ? 'Kept statements confirmed by the verifier' : 'Not used without a model'} />
        <Metric label="Removed" value={pct(s.rejection_rate)} hint="Model statements dropped for bad or unsupported citations" />
        <Metric label="Said “not in book”" value={pct(s.abstention_accuracy)} hint="Unanswerable questions correctly declined" tone={s.abstention_accuracy !== null && s.abstention_accuracy < 1 ? 'bad' : undefined} />
      </div>
      <div className="panel overflow-x-auto">
        <table className="w-full text-sm num">
          <thead className="text-left text-ink-soft"><tr className="border-b border-rule"><th className="p-3">Question</th><th className="p-3">Result</th><th className="p-3">Cited pages</th><th className="p-3">On target</th><th className="p-3">Removed</th><th className="p-3">Seconds</th></tr></thead>
          <tbody>{r.cases.map(c => (
            <tr key={c.case} className="border-b border-rule last:border-0">
              <td className="p-3 max-w-md">{c.question}{!c.answerable && <span className="block text-xs text-muted">not answerable from the book</span>}</td>
              <td className={`p-3 ${c.error || (c.answerable ? c.status === 'not_found' : c.status !== 'not_found') ? 'text-pencil' : ''}`}>{c.error ?? c.status.replace('_', ' ')}</td>
              <td className="p-3">{c.cited_pages.join(', ') || '—'}</td><td className="p-3">{c.cited ? `${c.correct_citations}/${c.cited}` : '—'}</td>
              <td className="p-3">{c.rejected}</td><td className="p-3">{c.seconds}</td>
            </tr>))}</tbody>
        </table>
      </div>
    </section>
  );
}
