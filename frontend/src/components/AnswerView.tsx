import { CheckCircle2, CircleSlash, Info } from 'lucide-react';
import { useState } from 'react';
import type { Answer, Claim } from '../lib/types';
import { Marked, PageLink } from './ui';

const STATUS = {
  answered: null,
  partial: 'The passages answer part of this question. Gaps are listed below.',
  not_found: 'The retrieved passages do not answer this question, so no answer was written. Try other wording, or check the passages on the right.',
  general_only: 'Nothing in the passages supports an answer. Only general background (uncited) is shown.',
};

/** Groups consecutive claims under their heading and numbers citations [1], [2]… in reading order. */
export function AnswerView({ answer, bookId, onCite }: { answer: Answer; bookId: string; onCite?: (claim: Claim, n: number) => void }) {
  const [active, setActive] = useState<number | null>(null);
  const cited = answer.claims.filter(c => !c.general);
  const number = (c: Claim) => cited.indexOf(c) + 1;
  const sections: { heading: string; claims: Claim[] }[] = [];
  for (const claim of answer.claims) {
    const last = sections.at(-1);
    if (last && (!claim.heading || claim.heading === last.heading)) last.claims.push(claim);
    else sections.push({ heading: claim.heading ?? '', claims: [claim] });
  }
  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] gap-6">
      <article className="min-w-0">
        {STATUS[answer.status] && (
          <p className={`flex gap-2 text-sm rounded-md px-3 py-2 mb-4 ${answer.status === 'not_found' ? 'bg-pencil-wash text-pencil' : 'bg-highlight-soft text-ink'}`}>
            <Info size={16} className="mt-0.5 shrink-0" aria-hidden />{STATUS[answer.status]}
          </p>
        )}
        <div className="reading space-y-4">
          {sections.map((section, i) => (
            <section key={i}>
              {section.heading && <h3 className="font-sans font-bold text-base mb-1.5">{section.heading}</h3>}
              <p>
                {section.claims.map((claim, j) => claim.general ? (
                  <span key={j} className="text-ink-soft" title="General knowledge, not from your textbook">{claim.text} <span className="font-sans text-xs align-super text-muted">uncited</span>{' '}</span>
                ) : (
                  <span key={j}>{claim.text}{' '}
                    <button className={`font-sans text-xs font-bold align-super px-1 rounded ${active === number(claim) ? 'bg-highlight' : 'bg-teal-wash text-teal-dark'}`}
                      aria-label={`Show source ${number(claim)}, page ${claim.page}`}
                      onClick={() => { setActive(number(claim)); onCite?.(claim, number(claim)); document.getElementById(`quote-${number(claim)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>
                      {number(claim)}
                    </button>{' '}
                  </span>
                ))}
              </p>
            </section>
          ))}
        </div>
        {answer.missing && <p className="mt-4 text-sm text-ink-soft"><strong>Not covered by the passages:</strong> {answer.missing}</p>}
        {!!answer.rejected.length && (
          <details className="mt-5 text-sm">
            <summary className="cursor-pointer font-semibold text-pencil flex items-center gap-1.5"><CircleSlash size={15} aria-hidden />{answer.rejected.length} statement{answer.rejected.length > 1 ? 's' : ''} removed because the source did not support {answer.rejected.length > 1 ? 'them' : 'it'}</summary>
            <ul className="mt-2 space-y-2">
              {answer.rejected.map((r, i) => <li key={i} className="border-l-2 border-pencil/40 pl-3"><s className="text-ink-soft">{r.text}</s><span className="block text-xs text-muted">{r.reason}</span></li>)}
            </ul>
          </details>
        )}
        <p className="mt-5 text-xs text-muted num">
          {answer.mode === 'generated' ? `Written by ${answer.model}` : 'Exact sentences from the textbook, no model'}
          {answer.timings.total_s !== undefined && ` · ${answer.timings.total_s}s`}
          {!!answer.unmatched_terms.length && ` · not found in cited text: ${answer.unmatched_terms.join(', ')}`}
        </p>
      </article>
      <aside className="space-y-3 min-w-0" aria-label="Sources for this answer">
        <h3 className="text-sm font-semibold text-ink-soft">Where each statement comes from</h3>
        {cited.map(claim => {
          const n = number(claim);
          return (
            <figure key={n} id={`quote-${n}`} className={`panel p-4 ${active === n ? 'ring-2 ring-highlight' : ''}`}>
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs font-bold bg-teal-wash text-teal-dark rounded px-1.5">{n}</span>
                <span className="flex items-center gap-3">
                  {claim.verified && <span className="flex items-center gap-1 text-xs text-pass"><CheckCircle2 size={13} aria-hidden />Support checked</span>}
                  <PageLink bookId={bookId} page={claim.page!} />
                </span>
              </div>
              <blockquote className="font-serif text-[0.95rem] leading-relaxed text-ink-soft max-h-56 overflow-y-auto">
                <Marked text={claim.excerpt ?? ''} start={claim.offset} length={claim.quote?.length} />
              </blockquote>
            </figure>
          );
        })}
      </aside>
    </div>
  );
}
