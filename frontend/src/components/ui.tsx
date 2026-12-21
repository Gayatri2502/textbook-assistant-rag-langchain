import { AlertCircle, ExternalLink, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { StaggerItem } from './motion';
import type { ReactNode } from 'react';
import { useApp } from '../lib/store';
import type { Match } from '../lib/types';

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex gap-2 items-start text-sm text-pencil bg-pencil-wash border border-pencil/20 rounded-xl px-3.5 py-2.5">
      <AlertCircle size={16} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function ProgressBar({ message, value }: { message: string; value: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-1.5">
      <div className="h-1.5 rounded-full bg-paper overflow-hidden">
        <motion.div className="h-full rounded-full bg-teal" initial={false} animate={{ width: `${Math.max(3, value * 100)}%` }} transition={{ type: 'spring', stiffness: 120, damping: 24 }} />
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
    <div className="panel text-center py-14 px-6 max-w-lg mx-auto mt-6">
      <h2 className="text-2xl font-semibold mb-2">{title}</h2>
      <div className="text-ink-soft text-sm mb-5">{children}</div>
      {action}
    </div>
  );
}

export function Metric({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="px-4 py-3.5 rounded-2xl hover:bg-paper transition-colors">
      <div className={`text-[1.75rem] leading-tight font-semibold tracking-tight num ${tone === 'good' ? 'text-pass' : tone === 'bad' ? 'text-pencil' : ''}`}>{value}</div>
      <div className="text-sm font-medium">{label}</div>
      {hint && <div className="text-xs text-muted mt-0.5 max-w-[26ch]">{hint}</div>}
    </div>
  );
}

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);

/** Large page title with an eyebrow, a description and contextual actions on the right. */
export function PageHeader({ eyebrow, title, children, actions }: { eyebrow?: string; title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-4 pt-2">
      <div className="flex-1 min-w-[16rem]">
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <h1 className="text-3xl sm:text-[2.35rem] leading-[1.08] font-semibold">{title}</h1>
        {children && <div className="text-ink-soft mt-2 max-w-prose">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** KPI card. Use inside <Stagger> for a staggered entrance. */
export function StatCard({ icon: Icon, label, value, hint, tone }: { icon: LucideIcon; label: string; value: ReactNode; hint?: ReactNode; tone?: 'good' | 'warn' | 'bad' }) {
  const toneClass = tone === 'good' ? 'text-pass' : tone === 'warn' ? 'text-warn' : tone === 'bad' ? 'text-pencil' : 'text-ink';
  return (
    <StaggerItem className="panel lift p-4 min-w-0" whileHover={{ scale: 1.01 }}>
      <div className="flex items-center justify-between mb-3">
        <span className="eyebrow">{label}</span>
        <span className="grid place-items-center size-8 rounded-xl bg-paper text-ink-soft"><Icon size={16} aria-hidden /></span>
      </div>
      <div className={`text-[1.7rem] leading-none font-semibold tracking-tight num truncate ${toneClass}`}>{value}</div>
      {hint && <div className="text-xs text-muted mt-2 truncate">{hint}</div>}
    </StaggerItem>
  );
}
