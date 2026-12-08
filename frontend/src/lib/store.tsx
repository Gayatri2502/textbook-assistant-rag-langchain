import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BrowserEngine } from './browserEngine';
import { LocalEngine, type Engine } from './engine';
import type { BookListItem, BookSummary, Status } from './types';

interface AppState {
  engine: Engine;
  status: Status | null;
  books: BookListItem[];
  book: BookSummary | null;
  connection: { mode: 'auto' | 'local' | 'browser'; url: string };
  setConnection(c: { mode: 'auto' | 'local' | 'browser'; url: string }): void;
  selectBook(id: string | null): Promise<void>;
  refresh(): Promise<void>;
  addBook(book: BookSummary): void;
  error: string | null;
}

const Ctx = createContext<AppState | null>(null);
const browser = new BrowserEngine();
const saved = () => { try { return JSON.parse(localStorage.getItem('textbook:connection') ?? ''); } catch { return null; } };

export function AppProvider({ children }: { children: ReactNode }) {
  const [connection, setConnectionState] = useState<AppState['connection']>(saved() ?? { mode: 'auto', url: 'http://127.0.0.1:8001' });
  const [engine, setEngine] = useState<Engine>(browser);
  const [status, setStatus] = useState<Status | null>(null);
  const [books, setBooks] = useState<BookListItem[]>([]);
  const [book, setBook] = useState<BookSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Decide which engine to use: same-origin backend → configured backend → in-browser demo.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const candidates: Engine[] = connection.mode === 'browser' ? [] :
        connection.mode === 'local' ? [new LocalEngine(connection.url.replace(/\/$/, ''))] :
        [new LocalEngine(''), new LocalEngine(connection.url.replace(/\/$/, ''))];
      for (const candidate of candidates) {
        try {
          const s = await candidate.status();
          if (cancelled) return;
          setEngine(candidate); setStatus(s); setError(null);
          return;
        } catch { /* try next */ }
      }
      if (cancelled) return;
      setEngine(browser); setStatus(await browser.status());
      setError(connection.mode === 'local' ? `No backend answered at ${connection.url}. Using the in-browser demo.` : null);
    })();
    return () => { cancelled = true; };
  }, [connection]);

  const refresh = useCallback(async () => {
    try { setBooks(await engine.listBooks()); } catch (e) { setError((e as Error).message); }
  }, [engine]);

  useEffect(() => { setBook(null); void refresh(); }, [refresh]);

  useEffect(() => {
    const last = localStorage.getItem(`textbook:last:${engine.kind}`);
    if (!book && last && books.some(b => b.id === last)) void engine.getBook(last).then(setBook).catch(() => undefined);
    else if (!book && books.length) void engine.getBook(books[0].id).then(setBook).catch(() => undefined);
  }, [books, book, engine]);

  const value = useMemo<AppState>(() => ({
    engine, status, books, book, connection, error,
    setConnection(c) { localStorage.setItem('textbook:connection', JSON.stringify(c)); setConnectionState(c); },
    async selectBook(id) {
      if (!id) { setBook(null); return; }
      localStorage.setItem(`textbook:last:${engine.kind}`, id);
      setBook(await engine.getBook(id));
    },
    refresh,
    addBook(b) { setBook(b); localStorage.setItem(`textbook:last:${engine.kind}`, b.id); void refresh(); },
  }), [engine, status, books, book, connection, error, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const value = useContext(Ctx);
  if (!value) throw new Error('useApp outside AppProvider');
  return value;
}

export function useAsync<T>() {
  const [state, setState] = useState<{ busy: boolean; error: string | null; data: T | null }>({ busy: false, error: null, data: null });
  const run = useCallback(async (task: () => Promise<T>) => {
    setState(s => ({ ...s, busy: true, error: null }));
    try { const data = await task(); setState({ busy: false, error: null, data }); return data; }
    catch (e) { setState(s => ({ ...s, busy: false, error: (e as Error).message })); return null; }
  }, []);
  return { ...state, run, set: (data: T | null) => setState(s => ({ ...s, data })) };
}
