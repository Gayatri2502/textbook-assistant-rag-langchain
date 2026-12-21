import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react';
import {
  Bell, BookOpen, Check, ChevronDown, FlaskConical, Gauge, Library, Menu, Moon, PanelLeftClose, PanelLeftOpen, Plus, Settings, Sun, X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { useApp } from '../lib/store';
import { useTheme } from '../lib/theme';
import { Ambient, Modal, PageTransition, Segmented, spring } from './motion';
import { ErrorNote } from './ui';

const NAV = [
  { to: '/', label: 'Study', icon: BookOpen, end: true },
  { to: '/library', label: 'Library', icon: Library },
  { to: '/playground', label: 'Playground', icon: FlaskConical },
  { to: '/evaluate', label: 'Evaluate', icon: Gauge },
];

const SIDEBAR_KEY = 'textbook:sidebar';

export function Layout() {
  const { error } = useApp();
  const [settings, setSettings] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === 'collapsed');
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const outlet = useOutlet();

  useEffect(() => { localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'open'); }, [collapsed]);
  useEffect(() => { setDrawer(false); }, [location.pathname]);

  return (
    <MotionConfig reducedMotion="user">
      <Ambient />
      <div className="min-h-screen md:pl-[var(--sb)] transition-[padding] duration-500 ease-[cubic-bezier(.2,.8,.2,1)]"
        style={{ ['--sb' as string]: collapsed ? '100px' : '288px' }}>
        {/* Desktop: floating glass sidebar */}
        <motion.aside className="hidden md:flex fixed top-3 bottom-3 left-3 z-30 glass rounded-[22px] flex-col overflow-hidden"
          initial={false} animate={{ width: collapsed ? 76 : 264 }} transition={spring} aria-label="Sidebar">
          <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(c => !c)} onSettings={() => setSettings(true)} />
        </motion.aside>

        {/* Mobile: the same sidebar as a drawer */}
        <AnimatePresence>
          {drawer && (<>
            <motion.div key="scrim" className="md:hidden fixed inset-0 z-40" style={{ background: 'var(--scrim)', backdropFilter: 'blur(8px)' }}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} aria-hidden />
            <motion.aside key="drawer" className="md:hidden fixed top-3 bottom-3 left-3 z-50 w-[272px] glass-strong rounded-[22px] flex flex-col overflow-hidden"
              initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={spring} aria-label="Sidebar">
              <Sidebar collapsed={false} onClose={() => setDrawer(false)} onSettings={() => { setDrawer(false); setSettings(true); }} />
            </motion.aside>
          </>)}
        </AnimatePresence>

        <div className="min-w-0 px-3 md:pr-5 md:pl-0">
          <TopBar onMenu={() => setDrawer(true)} onSettings={() => setSettings(true)} />
          <main className="pt-4 pb-16 md:px-3 max-w-[1320px]">
            {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
            <AnimatePresence mode="wait" initial={false}>
              <PageTransition key={location.pathname}>{outlet}</PageTransition>
            </AnimatePresence>
          </main>
        </div>
      </div>
      <SettingsDialog open={settings} onClose={() => setSettings(false)} />
    </MotionConfig>
  );
}

function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <rect width="32" height="32" rx="9" fill="var(--ink)" />
      <rect x="7" y="17" width="18" height="6" rx="1.5" fill="#FFD60A" />
      <path d="M9 9h14M9 13h10" stroke="var(--bg)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Sidebar({ collapsed, onToggle, onClose, onSettings }: { collapsed: boolean; onToggle?(): void; onClose?(): void; onSettings(): void }) {
  const { books, book, selectBook, engine, status } = useApp();
  const navigate = useNavigate();
  const ready = status?.ollama.answer_ready;
  const engineLabel = engine.kind === 'local' ? (ready ? 'Local model ready' : 'Model missing') : 'In-browser demo';
  const dot = engine.kind === 'local' ? (ready ? 'bg-pass' : 'bg-warn') : 'bg-teal';
  return (
    <>
      <div className={`flex items-center gap-3 pt-4 pb-3 ${collapsed ? 'px-[22px]' : 'px-4'}`}>
        <Logo />
        <AnimatePresence initial={false}>
          {!collapsed && (
            <motion.div className="leading-tight min-w-0 flex-1" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -6 }} transition={{ duration: 0.2 }}>
              <div className="font-semibold tracking-tight whitespace-nowrap">Textbook Assistant</div>
              <div className="text-xs text-muted whitespace-nowrap">Answers you can check</div>
            </motion.div>
          )}
        </AnimatePresence>
        {onClose && <button className="icon-btn ml-auto" onClick={onClose} aria-label="Close menu"><X size={18} /></button>}
      </div>

      <nav className="px-3 pt-2 space-y-0.5" aria-label="Main">
        <LayoutGroup id={onClose ? 'drawer-nav' : 'side-nav'}>
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} title={collapsed ? label : undefined}
              className={({ isActive }) => `relative flex items-center gap-3 h-10 rounded-xl text-sm font-medium transition-colors ${collapsed ? 'justify-center' : 'px-3'} ${isActive ? 'text-ink' : 'text-ink-soft hover:text-ink hover:bg-paper'}`}>
              {({ isActive }) => (<>
                {isActive && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-xl seg-thumb" transition={spring} />}
                <Icon size={18} aria-hidden className="relative" />
                {!collapsed && <span className="relative">{label}</span>}
              </>)}
            </NavLink>
          ))}
        </LayoutGroup>
      </nav>

      <div className="mx-4 my-4 h-px bg-rule" />

      <div className="flex-1 min-h-0 overflow-y-auto px-3">
        {collapsed ? (
          <button className="icon-btn mx-auto flex" aria-label="Add a textbook" title="Add a textbook" onClick={() => navigate('/library')}><Plus size={18} /></button>
        ) : (<>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <h2 className="eyebrow">Your textbooks</h2>
            <button className="icon-btn !w-7 !h-7" aria-label="Add a textbook" onClick={() => navigate('/library')}><Plus size={16} /></button>
          </div>
          <ul className="space-y-0.5">
            {books.map(b => (
              <li key={b.id}>
                <button onClick={() => { void selectBook(b.id); onClose?.(); }} aria-current={book?.id === b.id}
                  className={`w-full text-left px-3 py-2 rounded-xl text-sm transition-colors ${book?.id === b.id ? 'bg-paper text-ink' : 'text-ink-soft hover:bg-paper hover:text-ink'}`}>
                  <span className="flex items-center gap-2">
                    <span className="block truncate flex-1 font-medium">{b.name.replace(/\.pdf$/i, '')}</span>
                    {book?.id === b.id && <Check size={14} className="text-teal shrink-0" aria-hidden />}
                  </span>
                  <span className="text-xs text-muted num">{b.pages} pages</span>
                </button>
              </li>
            ))}
            {!books.length && <li className="px-3 text-sm text-muted">No textbooks yet. <NavLink className="text-teal font-medium" to="/library">Add one</NavLink>.</li>}
          </ul>
        </>)}
      </div>

      <div className="p-3 space-y-1">
        <button className={`w-full flex items-center gap-2.5 h-10 rounded-xl text-sm text-ink-soft hover:text-ink hover:bg-paper transition-colors ${collapsed ? 'justify-center' : 'px-3'}`}
          onClick={onSettings} title={collapsed ? `${engineLabel} · Settings` : undefined} aria-label={`${engineLabel}. Open settings`}>
          <span className="relative flex size-2.5 shrink-0" aria-hidden>
            <span className={`absolute inline-flex size-full rounded-full opacity-60 animate-ping ${dot}`} style={{ animationDuration: '2.4s' }} />
            <span className={`relative inline-flex size-2.5 rounded-full ${dot}`} />
          </span>
          {!collapsed && <><span className="flex-1 text-left truncate">{engineLabel}</span><Settings size={16} aria-hidden /></>}
        </button>
        {onToggle && (
          <button className={`w-full flex items-center gap-2.5 h-10 rounded-xl text-sm text-muted hover:text-ink hover:bg-paper transition-colors ${collapsed ? 'justify-center' : 'px-3'}`}
            onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}>
            {collapsed ? <PanelLeftOpen size={17} /> : <><PanelLeftClose size={17} /><span>Collapse</span></>}
          </button>
        )}
      </div>
    </>
  );
}

const TITLES: Record<string, string> = { '/': 'Study', '/library': 'Library', '/playground': 'Playground', '/evaluate': 'Evaluate' };

function TopBar({ onMenu, onSettings }: { onMenu(): void; onSettings(): void }) {
  const { pathname } = useLocation();
  const [theme, toggleTheme] = useTheme();
  return (
    <header className="sticky top-3 z-20 mt-3 md:mx-3">
      <div className="glass rounded-[18px] h-14 px-2 sm:px-3 flex items-center gap-2">
        <button className="icon-btn md:hidden" onClick={onMenu} aria-label="Open menu"><Menu size={19} /></button>
        <div className="md:hidden"><Logo size={26} /></div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={pathname} className="hidden sm:block text-sm font-semibold px-2"
            initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}>
            {TITLES[pathname] ?? 'Study'}
          </motion.span>
        </AnimatePresence>
        <span className="hidden sm:block h-5 w-px bg-rule" aria-hidden />
        <BookSwitcher />
        <div className="ml-auto flex items-center gap-1">
          <Notifications />
          <button className="icon-btn" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title="Toggle theme">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={theme} initial={{ rotate: -90, opacity: 0, scale: 0.6 }} animate={{ rotate: 0, opacity: 1, scale: 1 }} exit={{ rotate: 90, opacity: 0, scale: 0.6 }} transition={spring}>
                {theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}
              </motion.span>
            </AnimatePresence>
          </button>
          <button className="icon-btn" onClick={onSettings} aria-label="Settings" title="Settings"><Settings size={18} /></button>
        </div>
      </div>
    </header>
  );
}

/** Glass dropdown that closes on outside click and Escape. */
function Dropdown({ trigger, children, align = 'left', label }: { trigger: (open: boolean) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', click);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className="relative min-w-0" ref={ref}>
      <button type="button" className="min-w-0 max-w-full" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="true" aria-label={label}>{trigger(open)}</button>
      <AnimatePresence>
        {open && (
          <motion.div className={`absolute top-[calc(100%+10px)] ${align === 'right' ? 'right-0' : 'left-0'} menu rounded-2xl p-1.5 w-[min(340px,calc(100vw-24px))] z-40`}
            initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={spring} style={{ transformOrigin: align === 'right' ? 'top right' : 'top left' }}>
            {children(() => setOpen(false))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function BookSwitcher() {
  const { books, book, selectBook } = useApp();
  const navigate = useNavigate();
  return (
    <Dropdown label="Switch textbook" trigger={open => (
      <span className="flex items-center gap-2 h-9 px-3 rounded-xl hover:bg-paper transition-colors min-w-0">
        <BookOpen size={15} className="text-muted shrink-0" aria-hidden />
        <span className="text-sm truncate max-w-[34vw] sm:max-w-[320px]">{book ? book.name.replace(/\.pdf$/i, '') : 'No textbook'}</span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={spring} className="text-muted shrink-0"><ChevronDown size={15} /></motion.span>
      </span>
    )}>
      {close => (<>
        <p className="eyebrow px-3 pt-2 pb-1.5">Textbooks</p>
        <ul className="max-h-72 overflow-y-auto">
          {books.map(b => (
            <li key={b.id}>
              <button className="w-full flex items-center gap-3 text-left px-3 py-2 rounded-xl hover:bg-paper" onClick={() => { void selectBook(b.id); close(); }}>
                <span className="flex-1 min-w-0"><span className="block truncate text-sm font-medium">{b.name.replace(/\.pdf$/i, '')}</span><span className="text-xs text-muted num">{b.pages} pages</span></span>
                {book?.id === b.id && <Check size={15} className="text-teal" aria-hidden />}
              </button>
            </li>
          ))}
          {!books.length && <li className="px-3 py-2 text-sm text-muted">No textbooks yet.</li>}
        </ul>
        <div className="h-px bg-rule my-1.5 mx-2" />
        <button className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium hover:bg-paper" onClick={() => { navigate('/library'); close(); }}><Plus size={15} />Add a textbook</button>
      </>)}
    </Dropdown>
  );
}

/** Real system notices only: engine, model and index state. Nothing invented. */
function Notifications() {
  const { engine, status, book, error } = useApp();
  const o = status?.ollama;
  const notes: { tone: 'ok' | 'warn' | 'bad'; title: string; body: string }[] = [];
  if (error) notes.push({ tone: 'bad', title: 'Connection', body: error });
  if (engine.kind === 'browser') notes.push({ tone: 'warn', title: 'Running in your browser', body: 'Explained answers and a saved library need the local backend. Open Settings to connect it.' });
  if (engine.kind === 'local' && o) {
    notes.push(o.running ? { tone: 'ok', title: 'Ollama is running', body: `Connected to ${engine.label}.` } : { tone: 'bad', title: 'Ollama is not running', body: 'Start Ollama to write explained answers.' });
    if (!o.answer_ready) notes.push({ tone: 'warn', title: 'Answer model missing', body: `Run: ollama pull ${o.answer_model}` });
    if (!o.embed_ready) notes.push({ tone: 'warn', title: 'Embedding model missing', body: `Run: ollama pull ${o.embed_model}` });
  }
  if (book && !book.embedding) notes.push({ tone: 'warn', title: 'Keyword index only', body: `“${book.name}” has no meaning vectors. Re-index it to compare search methods.` });
  const alerts = notes.filter(n => n.tone !== 'ok').length;
  const color = { ok: 'bg-pass', warn: 'bg-warn', bad: 'bg-pencil' };
  return (
    <Dropdown align="right" label={`Notifications, ${alerts} need attention`} trigger={() => (
      <span className="icon-btn relative">
        <Bell size={18} />
        {alerts > 0 && <span className="absolute top-1.5 right-1.5 min-w-4 h-4 px-1 rounded-full bg-pencil text-white text-[10px] font-bold grid place-items-center num">{alerts}</span>}
      </span>
    )}>
      {() => (<>
        <p className="eyebrow px-3 pt-2 pb-1.5">Status</p>
        <ul className="space-y-0.5">
          {notes.map((n, i) => (
            <li key={i} className="flex gap-3 px-3 py-2.5 rounded-xl hover:bg-paper">
              <span className={`mt-1.5 size-2 rounded-full shrink-0 ${color[n.tone]}`} aria-hidden />
              <span className="min-w-0"><span className="block text-sm font-medium">{n.title}</span><span className="block text-xs text-ink-soft break-words">{n.body}</span></span>
            </li>
          ))}
          {!notes.length && <li className="px-3 py-3 text-sm text-muted">Everything is working.</li>}
        </ul>
      </>)}
    </Dropdown>
  );
}

function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { connection, setConnection, status, engine } = useApp();
  const [theme, , setTheme] = useTheme();
  const [mode, setMode] = useState(connection.mode);
  const [url, setUrl] = useState(connection.url);
  useEffect(() => { if (open) { setMode(connection.mode); setUrl(connection.url); } }, [open, connection]);
  const o = status?.ollama;
  return (
    <Modal open={open} onClose={onClose} labelledBy="settings-title">
      <div className="space-y-5">
        <div className="flex justify-between items-start">
          <div><p className="eyebrow mb-1">Settings</p><h2 id="settings-title" className="text-xl font-semibold">Where answers are computed</h2></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <Segmented label="Engine" value={mode} onChange={setMode}
          options={[{ id: 'auto', label: 'Automatic' }, { id: 'local', label: 'Local backend' }, { id: 'browser', label: 'Browser only' }]} />
        <p className="text-sm text-ink-soft">
          {mode === 'browser' ? 'Indexing, search and exact-sentence answers run in this tab. Books are not saved after you close it.'
            : 'The local backend runs on your computer with Ollama. It keeps your library, writes explained answers and runs full evaluations.'}
        </p>
        <AnimatePresence initial={false}>
          {mode !== 'browser' && (
            <motion.label className="block overflow-hidden" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring}>
              <span className="label">Backend address</span>
              <input className="field font-mono text-sm" value={url} onChange={e => setUrl(e.target.value)} />
            </motion.label>
          )}
        </AnimatePresence>
        <div className="rounded-2xl bg-paper border border-rule p-4 text-sm space-y-1.5">
          <p><span className="text-muted">Now using</span> <strong className="font-semibold">{engine.label}</strong></p>
          {engine.kind === 'local' && o && (<>
            <p>Ollama: {o.running ? <span className="text-pass">running</span> : <span className="text-pencil">not running</span>}</p>
            <p>Answer model <code>{o.answer_model}</code>: {o.answer_ready ? <span className="text-pass">installed</span> : <span className="text-pencil">run <code>ollama pull {o.answer_model}</code></span>}</p>
            <p>Embedding model <code>{o.embed_model}</code>: {o.embed_ready ? <span className="text-pass">installed</span> : <span className="text-pencil">run <code>ollama pull {o.embed_model}</code></span>}</p>
          </>)}
        </div>
        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-sm text-ink-soft">Appearance</span>
          <Segmented label="Theme" value={theme} onChange={setTheme} options={[{ id: 'light', label: <span className="flex items-center gap-1.5"><Sun size={14} />Light</span> }, { id: 'dark', label: <span className="flex items-center gap-1.5"><Moon size={14} />Dark</span> }]} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => { setConnection({ mode, url }); onClose(); }}>Save and reconnect</button>
        </div>
      </div>
    </Modal>
  );
}
