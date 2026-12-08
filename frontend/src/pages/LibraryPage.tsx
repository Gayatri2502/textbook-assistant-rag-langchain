import { FileUp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../lib/store';
import type { IndexOptions } from '../lib/types';
import { ErrorNote, ProgressBar } from '../components/ui';

export function LibraryPage() {
  const { engine, books, addBook, refresh, status, book, selectBook } = useApp();
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [options, setOptions] = useState<IndexOptions>({ size: 700, overlap: 80, strategy: 'recursive', dense: true });
  const [progress, setProgress] = useState<{ message: string; value: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const denseAvailable = engine.kind === 'browser' || status?.ollama.embed_ready;

  async function index() {
    if (!file) return;
    setError(null);
    setProgress({ message: 'Starting…', value: 0 });
    try {
      const summary = await engine.indexBook(file, { ...options, dense: options.dense && !!denseAvailable }, (message, value) => setProgress({ message, value }));
      addBook(summary);
      navigate('/');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  }

  async function remove(id: string, name: string) {
    if (!confirm(`Delete “${name}” and its index? This cannot be undone.`)) return;
    await engine.deleteBook(id);
    if (book?.id === id) await selectBook(null);
    await refresh();
  }

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] gap-8">
      <section>
        <h1 className="text-2xl font-bold mb-1">Add a textbook</h1>
        <p className="text-ink-soft mb-5 max-w-prose">Choose a PDF with selectable text. Each passage keeps its page number, so every answer can send you back to the exact page.</p>
        <div className="panel p-5 space-y-5">
          <label className={`flex flex-col items-center justify-center gap-2 border-2 border-dashed rounded-lg p-8 cursor-pointer text-center ${file ? 'border-teal bg-teal-wash/40' : 'border-rule hover:border-ink-soft'}`}>
            <FileUp aria-hidden />
            <span className="font-semibold">{file ? file.name : 'Choose a PDF'}</span>
            <span className="text-sm text-muted">{file ? `${(file.size / 1048576).toFixed(1)} MB` : engine.kind === 'local' ? 'Up to 500 MB and 5,000 pages' : 'Up to 1,500 pages in the browser demo'}</span>
            <input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={e => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <label className="flex gap-3 items-start">
            <input type="checkbox" className="mt-1 accent-teal" checked={options.dense && !!denseAvailable} disabled={!denseAvailable}
              onChange={e => setOptions({ ...options, dense: e.target.checked })} />
            <span><span className="font-semibold">Search by meaning, not only by keywords</span>
              <span className="block text-sm text-ink-soft">Adds MiniLM embeddings so a question can find a passage that uses different words. Indexing takes longer.
                {!denseAvailable && <> Install it with <code>ollama pull all-minilm</code>.</>}</span></span>
          </label>
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Passage settings</summary>
            <div className="grid sm:grid-cols-3 gap-3 mt-3">
              <label><span className="label">Splitting</span>
                <select className="field" value={options.strategy} onChange={e => setOptions({ ...options, strategy: e.target.value as IndexOptions['strategy'] })}>
                  <option value="recursive">At paragraph and sentence breaks</option><option value="fixed">Fixed length</option><option value="parent-child">Small passages, wider context</option>
                </select></label>
              <label><span className="label">Passage length (characters)</span><input className="field num" type="number" min={150} max={3500} value={options.size} onChange={e => setOptions({ ...options, size: +e.target.value })} /></label>
              <label><span className="label">Overlap (characters)</span><input className="field num" type="number" min={0} max={500} value={options.overlap} onChange={e => setOptions({ ...options, overlap: +e.target.value })} /></label>
            </div>
            <p className="text-muted mt-2">Compare settings on your own questions in Evaluate before changing the defaults.</p>
          </details>
          {progress ? <ProgressBar message={progress.message} value={progress.value} /> :
            <button className="btn btn-primary" disabled={!file || options.overlap >= options.size} onClick={index}>Index textbook</button>}
          <ErrorNote>{error}</ErrorNote>
        </div>
      </section>
      <section>
        <h2 className="text-lg font-bold mb-3">Library</h2>
        {engine.kind === 'browser' && <p className="text-sm text-ink-soft mb-3">Browser demo books stay in this tab only. Run the local app to keep a library.</p>}
        <ul className="panel divide-y divide-rule">
          {books.map(b => (
            <li key={b.id} className="flex items-center gap-3 px-4 py-3">
              <button className="flex-1 text-left min-w-0" onClick={() => { void selectBook(b.id).then(() => navigate('/')); }}>
                <span className="block font-semibold truncate">{b.name}</span>
                <span className="text-sm text-muted num">{b.pages} pages{b.dense ? ' · keyword + meaning search' : ' · keyword search'}</span>
              </button>
              <button className="btn btn-quiet !p-2 text-pencil" aria-label={`Delete ${b.name}`} onClick={() => remove(b.id, b.name)}><Trash2 size={16} /></button>
            </li>
          ))}
          {!books.length && <li className="px-4 py-6 text-sm text-muted">Indexed textbooks appear here.</li>}
        </ul>
      </section>
    </div>
  );
}
