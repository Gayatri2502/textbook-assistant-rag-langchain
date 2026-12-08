/**
 * In-browser engine for the hosted site: pdf.js extracts text, MiniLM (transformers.js) embeds
 * passages, and a LangChain runnable performs retrieval. Nothing leaves the browser.
 * It supports indexing, search, extractive answers and retrieval evaluation. Generated answers
 * need the local backend with Ollama.
 */
import type { Engine, EvalRequest, Progress } from './engine';
import { ApiError } from './engine';
import { BM25, extractiveClaims, fuse, pca2, retrievalReport, splitPage, tokenize } from './retrieval';
import type { Answer, AnswerSettings, BookSummary, Chunk, EvalCase, EvalRun, IndexOptions, MapData, Method, SearchResult } from './types';

type Encoder = (text: string | string[], options: { pooling: 'mean'; normalize: boolean }) => Promise<{ tolist(): number[][] }>;

interface BrowserBook {
  summary: BookSummary;
  chunks: Chunk[];
  bm25: BM25;
  vectors: Float32Array[] | null;
  fileUrl: string;
  projection?: ReturnType<typeof pca2> & { sample: number[] };
}

let encoderPromise: Promise<Encoder> | null = null;
function encoder(progress?: Progress): Promise<Encoder> {
  encoderPromise ??= (async () => {
    progress?.('Downloading the MiniLM embedding model (about 23 MB, cached afterwards)…', 0.05);
    const { pipeline } = await import('@huggingface/transformers');
    const device = 'gpu' in navigator ? 'webgpu' : 'wasm';
    try {
      return (await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { device, dtype: device === 'webgpu' ? 'fp32' : 'q8' })) as unknown as Encoder;
    } catch {
      return (await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { device: 'wasm', dtype: 'q8' })) as unknown as Encoder;
    }
  })();
  encoderPromise.catch(() => { encoderPromise = null; });
  return encoderPromise;
}

const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const storageKey = (id: string, kind: string) => `textbook:${kind}:${id}`;
function load<T>(key: string, fallback: T): T { try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; } }

export class BrowserEngine implements Engine {
  kind = 'browser' as const;
  label = 'In-browser demo';
  private books = new Map<string, BrowserBook>();

  async status() {
    return { backend: 'browser' as const, ollama: { running: false, answer_ready: false, embed_ready: true, answer_model: '—', embed_model: 'Xenova/all-MiniLM-L6-v2' } };
  }
  async listBooks() { return [...this.books.values()].map(b => b.summary); }
  private book(id: string) {
    const b = this.books.get(id);
    if (!b) throw new ApiError('This book was indexed in a previous visit. In-browser books are not saved; index the PDF again.', 404);
    return b;
  }

  async indexBook(file: File, options: IndexOptions, progress: Progress): Promise<BookSummary> {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    const loading = pdfjs.getDocument({ data: await file.arrayBuffer() });
    const pdf = await loading.promise;
    if (pdf.numPages > 1500) { await loading.destroy(); throw new ApiError('The browser demo handles up to 1,500 pages. Use the local app for larger books.', 422); }
    const chunks: Chunk[] = [];
    let textPages = 0;
    const separators = options.separators ?? ['\n\n', '\n', '. ', ' '];
    for (let page = 1; page <= pdf.numPages; page++) {
      const content = await (await pdf.getPage(page)).getTextContent();
      const text = content.items.map(item => ('str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '')).join('').trim();
      if (text) textPages++;
      for (const [start, end] of splitPage(text, options.size, options.overlap, options.strategy, separators)) {
        chunks.push({ id: chunks.length + 1, page, text: text.slice(start, end), start, end, parent: null });
      }
      if (page % 10 === 0) progress(`Extracted page ${page} of ${pdf.numPages}`, 0.4 * page / pdf.numPages);
    }
    await loading.destroy();
    if (!chunks.length) throw new ApiError('No selectable text found. Run OCR on scanned pages first.', 422);
    let vectors: Float32Array[] | null = null;
    if (options.dense) {
      const encode = await encoder(progress);
      vectors = [];
      for (let i = 0; i < chunks.length; i += 16) {
        const batch = await encode(chunks.slice(i, i + 16).map(c => c.text), { pooling: 'mean', normalize: true });
        vectors.push(...batch.tolist().map(v => Float32Array.from(v)));
        progress(`Embedded ${Math.min(i + 16, chunks.length)} of ${chunks.length} passages`, 0.45 + 0.5 * (i + 16) / chunks.length);
      }
    }
    const id = crypto.randomUUID().replace(/-/g, '');
    const bm25 = new BM25(chunks.map(c => c.text));
    const methods: Method[] = vectors ? ['lexical', 'dense', 'hybrid'] : ['lexical'];
    const summary: BookSummary = {
      id, name: file.name, pages: pdf.numPages, text_pages: textPages, chunks: chunks.length, methods, default_method: methods.at(-1)!,
      embedding: vectors ? { model: 'all-MiniLM-L6-v2 (browser)', dimensions: vectors[0].length } : null,
      vocabulary: bm25.vocabulary, options: { ...options, separators }, dense: !!vectors, created_at: Date.now() / 1000,
    };
    this.books.set(id, { summary, chunks, bm25, vectors, fileUrl: URL.createObjectURL(file) });
    progress('Index ready', 1);
    return summary;
  }

  async getBook(id: string) { return this.book(id).summary; }
  async deleteBook(id: string) { const b = this.books.get(id); if (b) URL.revokeObjectURL(b.fileUrl); this.books.delete(id); }
  pdfUrl(id: string, page: number) { const b = this.books.get(id); return b ? `${b.fileUrl}#page=${page}` : null; }
  async chunks(id: string, offset: number, limit: number, page?: number) {
    const rows = this.book(id).chunks.filter(c => !page || c.page === page);
    return { total: rows.length, chunks: rows.slice(offset, offset + limit) };
  }

  private projection(b: BrowserBook) {
    if (!b.projection) {
      const n = b.chunks.length;
      const sample = [...new Set(Array.from({ length: Math.min(300, n) }, (_, i) => Math.round(i * (n - 1) / Math.max(Math.min(300, n) - 1, 1))))];
      const rows = sample.map(i => b.vectors ? Array.from(b.vectors[i]) : this.termVector(b, b.chunks[i].text));
      b.projection = { ...pca2(rows), sample };
    }
    return b.projection;
  }
  private vocabs = new WeakMap<BrowserBook, Map<string, number>>();
  private termVector(b: BrowserBook, text: string) {
    let vocab = this.vocabs.get(b);
    if (!vocab) {
      const counts = new Map<string, number>();
      b.chunks.forEach(c => tokenize(c.text).forEach(t => counts.set(t, (counts.get(t) ?? 0) + 1)));
      vocab = new Map([...counts].sort((a, c) => c[1] - a[1]).slice(0, 256).map(([t], i) => [t, i]));
      this.vocabs.set(b, vocab);
    }
    const v = Array(vocab.size).fill(0);
    tokenize(text).forEach(t => { const j = vocab!.get(t); if (j !== undefined) v[j] += 1; });
    const norm = Math.hypot(...v) || 1;
    return v.map(x => x / norm);
  }
  async map(id: string): Promise<MapData> {
    const b = this.book(id);
    const { mean, axes, explained, sample } = this.projection(b);
    const points = sample.map(i => {
      const row = b.vectors ? Array.from(b.vectors[i]) : this.termVector(b, b.chunks[i].text);
      const [x, y] = axes.map(a => row.reduce((s, v, j) => s + (v - mean[j]) * a[j], 0));
      return { id: b.chunks[i].id, page: b.chunks[i].page, x, y, text: b.chunks[i].text.slice(0, 220) };
    });
    return { points, explained_variance: explained, space: b.vectors ? 'MiniLM embeddings' : 'Term frequencies' };
  }

  private retrievers = new Map<string, { invoke(input: { question: string; k: number; method: Method }): Promise<SearchResult> }>();
  private async retriever(id: string) {
    if (!this.retrievers.has(id)) {
      const { RunnableLambda } = await import('@langchain/core/runnables');
      const b = this.book(id);
      this.retrievers.set(id, RunnableLambda.from(async ({ question, k, method }: { question: string; k: number; method: Method }) => {
        const started = performance.now();
        const lexical = b.bm25.scores(question, b.chunks.length);
        let dense: Float32Array | null = null;
        let queryVector: Float32Array | null = null;
        if (method !== 'lexical') {
          if (!b.vectors) throw new ApiError('Re-index with semantic search on to use this method.', 422);
          queryVector = Float32Array.from((await (await encoder())(question, { pooling: 'mean', normalize: true })).tolist()[0]);
          dense = Float32Array.from(b.vectors, v => dot(v, queryVector!));
        }
        const known = b.bm25.queryTerms(question);
        return { method, matches: fuse(method, b.chunks, lexical, dense, k), searched: b.chunks.length, query_terms: known,
          unknown_terms: [...new Set(tokenize(question))].filter(t => !known.includes(t)),
          score_label: { lexical: 'BM25', dense: 'Cosine', hybrid: 'RRF' }[method], latency_ms: +(performance.now() - started).toFixed(1),
          query_point: queryVector ? (() => { const p = this.projection(b); return p.axes.map(a => Array.from(queryVector!).reduce((s, v, j) => s + (v - p.mean[j]) * a[j], 0)); })() : null };
      }));
    }
    return this.retrievers.get(id)!;
  }
  async search(id: string, question: string, k: number, method?: Method) {
    const b = this.book(id);
    return (await this.retriever(id)).invoke({ question, k, method: method ?? b.summary.default_method });
  }
  async compare(id: string, question: string, k: number) {
    const out: Record<string, SearchResult> = {};
    for (const m of this.book(id).summary.methods) out[m] = await this.search(id, question, k, m);
    return out;
  }
  async answer(id: string, question: string, s: AnswerSettings): Promise<Answer> {
    if (s.mode === 'generated') throw new ApiError('Generated explanations run on your computer. Connect the local backend in Settings, or use Exact sentences.', 422);
    const started = performance.now();
    const { matches } = await this.search(id, question, s.k, s.method);
    const claims = extractiveClaims(question, matches);
    const covered = new Set(claims.flatMap(c => tokenize(c.quote ?? '')));
    return { mode: 'extractive', model: null, status: claims.length ? 'answered' : 'not_found', claims, rejected: [], missing: '',
      unmatched_terms: [...new Set(tokenize(question))].filter(t => !covered.has(t)), timings: { total_s: +((performance.now() - started) / 1000).toFixed(2) }, passages: matches };
  }
  async prompt() { return null; }
  async cases(id: string) { return load<EvalCase[]>(storageKey(id, 'cases'), []); }
  async saveCases(id: string, cases: EvalCase[]) { localStorage.setItem(storageKey(id, 'cases'), JSON.stringify(cases)); return cases; }
  async generateCases(): Promise<EvalCase[]> { throw new ApiError('Generating test questions needs the local model. Add questions by hand here.', 422); }
  async runEval(id: string, request: EvalRequest, progress: Progress): Promise<EvalRun> {
    if (request.kind === 'answer') throw new ApiError('Answer evaluation needs the local backend.', 422);
    const methods = request.methods.length ? request.methods : this.book(id).summary.methods;
    const result = await retrievalReport(await this.cases(id), request.k, methods, async (method, q) => {
      const r = await this.search(id, q, request.k, method);
      return { pages: r.matches.map(m => m.page), ms: r.latency_ms };
    }, (d, t) => progress(`Evaluated ${d} of ${t}`, d / t));
    const run: EvalRun = { id: crypto.randomUUID().slice(0, 12), kind: 'retrieval', created_at: Date.now() / 1000,
      config: { ...request, methods, index: this.book(id).summary.options }, result };
    localStorage.setItem(storageKey(id, 'runs'), JSON.stringify([run, ...(await this.runs(id))].slice(0, 20)));
    return run;
  }
  async runs(id: string) { return load<EvalRun[]>(storageKey(id, 'runs'), []); }
}
