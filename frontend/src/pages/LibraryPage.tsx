import { FileUp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../lib/store';
import type { IndexOptions } from '../lib/types';
import { ErrorNote, PageHeader, ProgressBar } from '../components/ui';
import { Modal } from '../components/motion';
import { AnimatePresence, motion } from 'motion/react';

export function LibraryPage() {
  const { engine, books, addBook, refresh, status, book, selectBook } = useApp();
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [options, setOptions] = useState<IndexOptions>({ size: 700, overlap: 80, strategy: 'recursive', dense: true });
  const [progress, setProgress] = useState<{ message: string; value: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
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

  async function remove(id: string) {
    setDeleting(true);
    try {
      await engine.deleteBook(id);
      if (book?.id === id) await selectBook(null);
      await refresh();
      setPending(null);
    } catch (e) {
      setError((e as Error).message);
      setPending(null);
    } finally {
      setDeleting(false);
    }
  }
  const totalPages = books.reduce((n, b) => n + b.pages, 0);

  return (
    <div className="space-y-6">
    <PageHeader eyebrow="Library" title="Your textbooks">
      Choose a PDF with selectable text. Each passage keeps its page number, so every answer can send you back to the exact page.
    </PageHeader>
    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] gap-6">
      <section>
        <h2 className="text-lg font-semibold mb-3">Add a textbook</h2>
        <div className="panel p-5 space-y-5">
          <label className={`flex flex-col items-center justify-center gap-2 border-[1.5px] border-dashed rounded-2xl p-10 cursor-pointer text-center transition-colors ${file ? 'border-teal bg-teal-wash' : 'border-rule bg-paper hover:border-ink-soft'}`}>
            <span className="grid place-items-center size-11 rounded-2xl glass mb-1"><FileUp size={20} aria-hidden /></span>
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
        <div className="flex items-baseline justify-between mb-3">
          <h2 className="text-lg font-semibold">Library</h2>
          <span className="text-sm text-muted num">{books.length} {books.length === 1 ? 'book' : 'books'} · {totalPages.toLocaleString()} pages</span>
        </div>
        {engine.kind === 'browser' && <p className="text-sm text-ink-soft mb-3">Browser demo books stay in this tab only. Run the local app to keep a library.</p>}
        <ul className="panel overflow-hidden divide-y divide-rule">
          <AnimatePresence initial={false}>
          {books.map(b => (
            <motion.li key={b.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
              transition={{ type: 'spring', stiffness: 250, damping: 25 }} className={`flex items-center gap-3 px-4 py-3 transition-colors hover:bg-paper ${book?.id === b.id ? 'bg-paper' : ''}`}>
              <button className="flex-1 text-left min-w-0" onClick={() => { void selectBook(b.id).then(() => navigate('/')); }}>
                <span className="block font-semibold truncate">{b.name}</span>
                <span className="text-sm text-muted num">{b.pages} pages{b.dense ? ' · keyword + meaning search' : ' · keyword search'}</span>
              </button>
              <button className="icon-btn !text-pencil" aria-label={`Delete ${b.name}`} onClick={() => setPending({ id: b.id, name: b.name })}><Trash2 size={16} /></button>
            </motion.li>
          ))}
          </AnimatePresence>
          {!books.length && <li className="px-4 py-6 text-sm text-muted">Indexed textbooks appear here.</li>}
        </ul>
      </section>
    </div>
    <Modal open={!!pending} onClose={() => !deleting && setPending(null)} labelledBy="delete-title" width="max-w-md">
      <div className="space-y-4">
        <span className="grid place-items-center size-11 rounded-2xl bg-pencil-wash text-pencil"><Trash2 size={20} aria-hidden /></span>
        <h2 id="delete-title" className="text-xl font-semibold">Delete this textbook?</h2>
        <p className="text-sm text-ink-soft">“{pending?.name}” and its index will be removed. This cannot be undone.</p>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn" disabled={deleting} onClick={() => setPending(null)}>Cancel</button>
          <button className="btn btn-primary !bg-pencil !border-pencil !text-white" disabled={deleting} onClick={() => pending && remove(pending.id)}>{deleting ? 'Deleting…' : 'Delete'}</button>
        </div>
      </div>
    </Modal>
    </div>
  );
}
