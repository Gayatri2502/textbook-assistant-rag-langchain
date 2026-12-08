import { AlertCircle, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp } from '../lib/store';
import type { Match } from '../lib/types';

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex gap-2 items-start text-sm text-pencil bg-pencil-wash border border-pencil/20 rounded-md px-3 py-2">
      <AlertCircle size={16} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function ProgressBar({ message, value }: { message: string; value: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-1.5">
      <div className="h-1.5 rounded-full bg-rule overflow-hidden">
        <div className="h-full bg-teal transition-[width] duration-500" style={{ width: `${Math.max(3, value * 100)}%` }} />
      </div>
      <p className="text-sm text-ink-soft">{message}</p>
    </div>
  );
}

export function PageLink({ bookId, page }: { bookId: string; page: number }) {
  const { engine } = useApp();
  const url = engine.pdfUrl(bookId, page);
  if (!url) return <span className="text-sm text-muted">Page {page}</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-teal hover:underline">
      Page {page} <ExternalLink size={13} aria-hidden />
    </a>
  );
}

/** Passage text with an optional span marked by the highlighter. */
export function Marked({ text, start, length, id }: { text: string; start?: number; length?: number; id?: string }) {
  if (start === undefined || length === undefined || start < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, start)}
      <mark id={id} className="marker text-ink">{text.slice(start, start + length)}</mark>
      {text.slice(start + length)}
    </>
  );
}

export function SignalLine({ match, label }: { match: Match; label: string }) {
  const s = match.signals;
  return (
    <p className="text-xs text-muted num">
      {label} {match.score.toFixed(label === 'RRF' ? 4 : 3)}
      {s.bm25_rank ? ` · keyword rank ${s.bm25_rank}` : ' · no keyword match'}
      {s.cosine !== null && (s.dense_rank ? ` · meaning rank ${s.dense_rank} (cos ${s.cosine.toFixed(2)})` : ` · cos ${s.cosine.toFixed(2)}`)}
    </p>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-center py-14 px-6 max-w-md mx-auto">
      <h2 className="font-serif text-xl mb-2">{title}</h2>
      <div className="text-ink-soft text-sm mb-5">{children}</div>
      {action}
    </div>
  );
}

export function Metric({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="px-4 py-3 border-l-2 border-rule">
      <div className={`text-2xl font-semibold num ${tone === 'good' ? 'text-pass' : tone === 'bad' ? 'text-pencil' : ''}`}>{value}</div>
      <div className="text-sm font-semibold">{label}</div>
      {hint && <div className="text-xs text-muted mt-0.5 max-w-[26ch]">{hint}</div>}
    </div>
  );
}

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
