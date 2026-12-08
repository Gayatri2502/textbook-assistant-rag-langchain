import { BookOpen, FlaskConical, Gauge, Plus, Settings, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useApp } from '../lib/store';
import { ErrorNote } from './ui';

const NAV = [
  { to: '/', label: 'Study', icon: BookOpen, end: true },
  { to: '/playground', label: 'Playground', icon: FlaskConical },
  { to: '/evaluate', label: 'Evaluate', icon: Gauge },
];

export function Layout() {
  const { books, book, selectBook, engine, status, error } = useApp();
  const [settings, setSettings] = useState(false);
  const navigate = useNavigate();
  const ready = status?.ollama.answer_ready;
  return (
    <div className="min-h-screen md:grid md:grid-cols-[250px_1fr]">
      <aside className="border-b md:border-b-0 md:border-r border-rule bg-sheet md:min-h-screen flex flex-col">
        <div className="px-5 pt-5 pb-4">
          <div className="flex items-center gap-2.5">
            <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="6" fill="#15233F" /><rect x="7" y="17" width="18" height="6" fill="#FFE14D" /><path d="M9 9h14M9 13h10" stroke="white" strokeWidth="2" /></svg>
            <div className="leading-tight"><div className="font-bold">Textbook Assistant</div><div className="text-xs text-muted">Answers you can check</div></div>
          </div>
        </div>
        <div className="px-3 flex-1">
          <div className="flex items-center justify-between px-2 mb-1.5">
            <h2 className="text-sm font-semibold text-ink-soft">Your textbooks</h2>
            <button className="btn btn-quiet !p-1" aria-label="Add a textbook" onClick={() => navigate('/library')}><Plus size={18} /></button>
          </div>
          <ul className="space-y-0.5">
            {books.map(b => (
              <li key={b.id}>
                <button onClick={() => { void selectBook(b.id); }} aria-current={book?.id === b.id}
                  className={`w-full text-left px-2 py-1.5 rounded-md text-sm ${book?.id === b.id ? 'bg-teal-wash text-teal-dark font-semibold' : 'hover:bg-paper'}`}>
                  <span className="block truncate">{b.name.replace(/\.pdf$/i, '')}</span>
                  <span className="text-xs text-muted num">{b.pages} pages</span>
                </button>
              </li>
            ))}
            {!books.length && <li className="px-2 text-sm text-muted">No textbooks yet. <NavLink className="text-teal font-semibold" to="/library">Add one</NavLink>.</li>}
          </ul>
        </div>
        <button className="m-3 flex items-center gap-2 px-3 py-2 rounded-md text-sm text-left hover:bg-paper" onClick={() => setSettings(true)}>
          <span className={`size-2 rounded-full ${engine.kind === 'local' ? (ready ? 'bg-pass' : 'bg-highlight') : 'bg-muted'}`} aria-hidden />
          <span className="flex-1">{engine.kind === 'local' ? (ready ? 'Local model ready' : 'Local backend · model missing') : 'In-browser demo'}</span>
          <Settings size={16} aria-hidden />
        </button>
      </aside>
      <div className="min-w-0">
        <header className="border-b border-rule bg-sheet/80 backdrop-blur sticky top-0 z-10">
          <nav className="flex gap-1 px-4 md:px-8 overflow-x-auto" aria-label="Main">
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) =>
                `flex items-center gap-2 px-3 py-3.5 text-sm font-semibold border-b-2 -mb-px ${isActive ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
                <Icon size={16} aria-hidden />{label}
              </NavLink>
            ))}
            <span className="ml-auto self-center text-sm text-muted truncate max-w-[40%] hidden sm:block">{book?.name}</span>
          </nav>
        </header>
        <main className="px-4 md:px-8 py-6 max-w-[1280px]">
          {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
          <Outlet />
        </main>
      </div>
      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
    </div>
  );
}

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { connection, setConnection, status, engine } = useApp();
  const [mode, setMode] = useState(connection.mode);
  const [url, setUrl] = useState(connection.url);
  const o = status?.ollama;
  return (
    <div className="fixed inset-0 bg-ink/30 grid place-items-center p-4 z-20" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={onClose}>
      <div className="panel w-full max-w-lg p-6 space-y-5" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-start">
          <h2 id="settings-title" className="text-lg font-bold">Where answers are computed</h2>
          <button className="btn btn-quiet !p-1" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="seg" role="group" aria-label="Engine">
          {(['auto', 'local', 'browser'] as const).map(m => (
            <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{{ auto: 'Automatic', local: 'Local backend', browser: 'Browser only' }[m]}</button>
          ))}
        </div>
        <p className="text-sm text-ink-soft">
          {mode === 'browser' ? 'Indexing, search and exact-sentence answers run in this tab. Books are not saved after you close it.'
            : 'The local backend runs on your computer with Ollama. It keeps your library, writes explained answers and runs full evaluations.'}
        </p>
        {mode !== 'browser' && (
          <label className="block"><span className="label">Backend address</span>
            <input className="field font-mono text-sm" value={url} onChange={e => setUrl(e.target.value)} /></label>
        )}
        <div className="text-sm border-t border-rule pt-4 space-y-1">
          <p><strong>Now using:</strong> {engine.label}</p>
          {engine.kind === 'local' && o && (<>
            <p>Ollama: {o.running ? 'running' : 'not running'}</p>
            <p>Answer model <code>{o.answer_model}</code>: {o.answer_ready ? 'installed' : <span className="text-pencil">run <code>ollama pull {o.answer_model}</code></span>}</p>
            <p>Embedding model <code>{o.embed_model}</code>: {o.embed_ready ? 'installed' : <span className="text-pencil">run <code>ollama pull {o.embed_model}</code></span>}</p>
          </>)}
        </div>
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => { setConnection({ mode, url }); onClose(); }}>Save and reconnect</button>
        </div>
      </div>
    </div>
  );
}
