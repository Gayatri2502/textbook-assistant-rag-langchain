/**
 * Retrieval and extractive-answer logic for the in-browser engine.
 * Mirrors textbook_assistant/index.py and answers.py so both engines rank the same way.
 */
import type { Chunk, Claim, Match, Method, RetrievalReport, EvalCase } from './types';

// sklearn's ENGLISH_STOP_WORDS (subset covering >99% of occurrences in English prose)
const STOP = new Set(`a about above across after afterwards again against all almost alone along already also although always am among amongst an and another any anyhow anyone anything anyway anywhere are around as at back be became because become becomes becoming been before beforehand behind being below beside besides between beyond both bottom but by call can cannot could de describe detail do done down due during each eg eight either eleven else elsewhere empty enough etc even ever every everyone everything everywhere except few fifteen fifty fill find fire first five for former formerly forty found four from front full further get give go had has hasnt have he hence her here hereafter hereby herein hereupon hers herself him himself his how however hundred i ie if in inc indeed interest into is it its itself keep last latter latterly least less ltd made many may me meanwhile might mill mine more moreover most mostly move much must my myself name namely neither never nevertheless next nine no nobody none noone nor not nothing now nowhere of off often on once one only onto or other others otherwise our ours ourselves out over own part per perhaps please put rather re same see seem seemed seeming seems serious several she should show side since sincere six sixty so some somehow someone something sometime sometimes somewhere still such system take ten than that the their them themselves then thence there thereafter thereby therefore therein thereupon these they thick thin third this those though three through throughout thru thus to together too top toward towards twelve twenty two un under until up upon us very via was we well were what whatever when whence whenever where whereafter whereas whereby wherein whereupon wherever whether which while whither who whoever whole whom whose why will with within without would yet you your yours yourself yourselves`.split(' '));
const QUESTION_WORDS = new Set(['doe', 'does', 'did', 'explain', 'describe', 'what', 'why', 'how', 'which', 'where', 'when', 'who']);
export const RRF_K = 60;
export const DENSE_FLOOR = 0.25;

export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (let word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (STOP.has(word) || word.length < 2) continue;
    if (word.length > 4 && word.endsWith('s') && !word.endsWith('ss')) word = word.slice(0, -1);
    out.push(word);
  }
  return out;
}

export function splitPage(text: string, size: number, overlap: number, strategy: string, separators: string[]): [number, number][] {
  const spans: [number, number][] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + size, text.length);
    if (strategy !== 'fixed' && end < text.length) {
      for (const sep of separators) {
        const from = start + Math.max(Math.floor(size / 2), overlap);
        const boundary = text.lastIndexOf(sep, end - sep.length);
        if (boundary >= from) { end = boundary + sep.length; break; }
      }
    }
    if (text.slice(start, end).trim()) spans.push([start, end]);
    if (end === text.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return spans;
}

export class BM25 {
  private postings = new Map<string, { doc: number; weight: number }[]>();
  private idf = new Map<string, number>();
  constructor(texts: string[], k1 = 1.5, b = 0.75) {
    const docs = texts.map(tokenize);
    const avg = docs.reduce((s, d) => s + d.length, 0) / Math.max(docs.length, 1);
    docs.forEach((tokens, doc) => {
      const counts = new Map<string, number>();
      tokens.forEach(t => counts.set(t, (counts.get(t) ?? 0) + 1));
      const norm = k1 * (1 - b + (b * tokens.length) / Math.max(avg, 1e-9));
      counts.forEach((tf, term) => {
        const list = this.postings.get(term) ?? [];
        list.push({ doc, weight: (tf * (k1 + 1)) / (tf + norm) });
        this.postings.set(term, list);
      });
    });
    this.postings.forEach((list, term) => this.idf.set(term, Math.log(1 + (docs.length - list.length + 0.5) / (list.length + 0.5))));
  }
  queryTerms(q: string) { return [...new Set(tokenize(q))].filter(t => this.postings.has(t)); }
  scores(q: string, n: number): Float32Array {
    const scores = new Float32Array(n);
    for (const term of this.queryTerms(q)) {
      const idf = this.idf.get(term)!;
      for (const { doc, weight } of this.postings.get(term)!) scores[doc] += idf * weight;
    }
    return scores;
  }
  get vocabulary() { return this.postings.size; }
}

export function rankBy(scores: ArrayLike<number>, floor: number): number[] {
  return Array.from(scores, (s, i) => [s, i] as const).filter(([s]) => s > floor).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, i]) => i);
}

export function rrf(...rankings: number[][]): { order: number[]; scores: Map<number, number> } {
  const scores = new Map<number, number>();
  for (const order of rankings) order.slice(0, 200).forEach((doc, i) => scores.set(doc, (scores.get(doc) ?? 0) + 1 / (RRF_K + i + 1)));
  return { order: [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)! || a - b), scores };
}

export function fuse(method: Method, chunks: Chunk[], lexical: Float32Array, dense: Float32Array | null, k: number): Match[] {
  const lexOrder = rankBy(lexical, 0);
  const denseOrder = dense ? rankBy(dense, DENSE_FLOOR - 1e-9) : [];
  const lexRank = new Map(lexOrder.map((d, i) => [d, i + 1]));
  const denseRank = new Map(denseOrder.map((d, i) => [d, i + 1]));
  let order: number[]; let fused: Map<number, number> | null = null;
  if (method === 'lexical') order = lexOrder;
  else if (method === 'dense') order = denseOrder;
  else ({ order, scores: fused } = rrf(lexOrder, denseOrder));
  return order.slice(0, k).map(i => ({
    ...chunks[i], excerpt: chunks[i].text,
    score: fused ? fused.get(i)! : method === 'lexical' ? lexical[i] : dense![i],
    signals: { bm25: +lexical[i].toFixed(3), bm25_rank: lexRank.get(i) ?? null, cosine: dense ? +dense[i].toFixed(3) : null, dense_rank: denseRank.get(i) ?? null },
  }));
}

// ---------------- extractive answers ----------------
const SENTENCE = /(?<=[.!?])\s+(?=[A-Z0-9("'])/;

export function sentences(text: string): string[] {
  const lines = text.split('\n');
  const blocks: string[] = []; let current: string[] = [];
  lines.forEach((line, i) => {
    const stripped = line.trim();
    const next = (lines[i + 1] ?? '').trim();
    const heading = stripped && stripped.split(/\s+/).length <= 8 && !/[.!?:,;]$/.test(stripped) && /^[A-Z]/.test(next) && !current.length;
    if (heading) { blocks.push(stripped); return; }
    current.push(line);
    if (/[.!?]$/.test(stripped)) { blocks.push(current.join(' ')); current = []; }
  });
  if (current.length) blocks.push(current.join(' '));
  return blocks.flatMap(b => b.split(SENTENCE)).map(s => s.trim()).filter(Boolean);
}

export const terms = (text: string) => new Set(tokenize(text).filter(t => !QUESTION_WORDS.has(t)));

export function locate(quote: string, excerpt: string): [string, number] | null {
  const direct = excerpt.indexOf(quote);
  if (direct >= 0) return [quote, direct];
  const pattern = quote.split(/\s+/).filter(Boolean).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const found = pattern ? new RegExp(pattern).exec(excerpt) : null;
  return found ? [found[0], found.index] : null;
}

export function extractiveClaims(question: string, matches: Match[], limit = 3): Claim[] {
  const keywords = terms(question);
  const pool = matches.flatMap((m, rank) => sentences(m.excerpt).filter(s => s.split(/\s+/).length >= 5).map(s => ({ rank, m, s, words: terms(s) })));
  const present = new Set([...keywords].filter(t => pool.some(p => p.words.has(t))));
  if (!present.size) return [];
  const weight = new Map([...present].map(t => [t, Math.log(1 + pool.length / pool.filter(p => p.words.has(t)).length) ** 2]));
  const total = [...weight.values()].reduce((a, b) => a + b, 0);
  const seen = new Set<string>();
  const candidates = pool.flatMap(p => {
    const shared = [...present].filter(t => p.words.has(t));
    if (!shared.length || seen.has(p.s)) return [];
    seen.add(p.s);
    return [{ ...p, coverage: shared.reduce((a, t) => a + weight.get(t)!, 0) / total }];
  }).sort((a, b) => b.coverage - a.coverage || a.rank - b.rank);
  const best = candidates[0]?.coverage ?? 0;
  const minimum = present.size > 1 ? Math.max(0.34, best * 0.6) : 1;
  return candidates.slice(0, limit).filter(c => c.coverage >= minimum).flatMap(c => {
    const found = locate(c.s, c.m.excerpt);
    return found ? [{ heading: '', text: c.s, quote: found[0], offset: found[1], chunk: c.m.id, page: c.m.page, excerpt: c.m.excerpt, general: false }] : [];
  });
}

// ---------------- evaluation ----------------
type PageSearch = (method: Method, question: string) => Promise<{ pages: number[]; ms: number }>;

export async function retrievalReport(cases: EvalCase[], k: number, methods: Method[], search: PageSearch,
  onProgress?: (done: number, total: number) => void): Promise<RetrievalReport> {
  const answerable = cases.filter(c => c.answerable && c.expected_pages.length);
  const report: RetrievalReport = { k, n: answerable.length, methods: {} };
  let done = 0;
  for (const method of methods) {
    const rows = [];
    for (const c of answerable) {
      const { pages, ms } = await search(method, c.question);
      onProgress?.(++done, answerable.length * methods.length);
      const expected = new Set(c.expected_pages);
      const rank = pages.findIndex(p => expected.has(p));
      rows.push({ case: c.id, question: c.question, expected: [...expected], retrieved: pages, hit: rank >= 0, rank: rank >= 0 ? rank + 1 : null,
        recall: [...expected].filter(p => pages.includes(p)).length / expected.size, latency_ms: ms });
    }
    const n = Math.max(rows.length, 1);
    report.methods[method] = {
      hit_at_k: rows.filter(r => r.hit).length / n,
      recall_at_k: rows.reduce((a, r) => a + r.recall, 0) / n,
      mrr: rows.reduce((a, r) => a + (r.rank ? 1 / r.rank : 0), 0) / n,
      latency_ms: rows.reduce((a, r) => a + r.latency_ms, 0) / n,
      cases: rows,
    };
  }
  return report;
}

/** 2-D PCA via power iteration (no dependency). Returns projected points and explained variance. */
export function pca2(rows: number[][]): { mean: number[]; axes: number[][]; explained: number[] } {
  const d = rows[0]?.length ?? 0;
  const mean = Array(d).fill(0);
  rows.forEach(r => r.forEach((v, j) => (mean[j] += v / rows.length)));
  const centered = rows.map(r => r.map((v, j) => v - mean[j]));
  const totalVar = centered.reduce((a, r) => a + r.reduce((s, v) => s + v * v, 0), 0) || 1;
  const axes: number[][] = []; const explained: number[] = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: d }, (_, j) => Math.sin(j + 1 + c));
    for (let it = 0; it < 60; it++) {
      const next = Array(d).fill(0);
      for (const r of centered) { const dot = r.reduce((s, x, j) => s + x * v[j], 0); r.forEach((x, j) => (next[j] += dot * x)); }
      for (const a of axes) { const p = next.reduce((s, x, j) => s + x * a[j], 0); a.forEach((x, j) => (next[j] -= p * x)); }
      const norm = Math.hypot(...next) || 1; v = next.map(x => x / norm);
    }
    axes.push(v);
    explained.push(centered.reduce((a, r) => a + r.reduce((s, x, j) => s + x * v[j], 0) ** 2, 0) / totalVar);
  }
  return { mean, axes, explained };
}
