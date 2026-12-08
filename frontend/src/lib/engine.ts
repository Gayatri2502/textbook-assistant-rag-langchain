import type { Answer, AnswerReport, AnswerSettings, BookListItem, BookSummary, Chunk, EvalCase, EvalRun, IndexOptions, Job,
  MapData, Method, SearchResult, Status } from './types';

export type Progress = (message: string, fraction: number) => void;

export interface EvalRequest { kind: 'retrieval' | 'answer'; methods: Method[]; k: number; mode: 'extractive' | 'generated' }

/** Everything the UI needs. Implemented by the local Python backend and by an in-browser engine. */
export interface Engine {
  kind: 'local' | 'browser';
  label: string;
  status(): Promise<Status>;
  listBooks(): Promise<BookListItem[]>;
  indexBook(file: File, options: IndexOptions, progress: Progress): Promise<BookSummary>;
  getBook(id: string): Promise<BookSummary>;
  deleteBook(id: string): Promise<void>;
  pdfUrl(id: string, page: number): string | null;
  chunks(id: string, offset: number, limit: number, page?: number): Promise<{ total: number; chunks: Chunk[] }>;
  map(id: string): Promise<MapData>;
  search(id: string, question: string, k: number, method?: Method, project?: boolean): Promise<SearchResult>;
  compare(id: string, question: string, k: number): Promise<Record<string, SearchResult>>;
  answer(id: string, question: string, settings: AnswerSettings): Promise<Answer>;
  prompt(id: string, question: string, settings: AnswerSettings): Promise<{ messages: { role: string; content: string }[]; approx_tokens: number } | null>;
  cases(id: string): Promise<EvalCase[]>;
  saveCases(id: string, cases: EvalCase[]): Promise<EvalCase[]>;
  generateCases(id: string, count: number, progress: Progress): Promise<EvalCase[]>;
  runEval(id: string, request: EvalRequest, progress: Progress): Promise<EvalRun>;
  runs(id: string): Promise<EvalRun[]>;
}

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export class LocalEngine implements Engine {
  kind = 'local' as const;
  label = 'Local backend';
  constructor(public base = '') {}

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetch(this.base + path, init);
    } catch {
      throw new ApiError('Cannot reach the local backend. Start it with ./run.sh and check the address in Settings.', 0);
    }
    const isJson = response.headers.get('content-type')?.includes('json');
    // A static host answers unknown paths with the app's index.html (status 200). That is not a backend.
    if (!isJson && path.startsWith('/api/') && !path.includes('/pdf')) {
      throw new ApiError('No Textbook Assistant backend at this address.', response.status === 200 ? 404 : response.status);
    }
    const body = isJson ? await response.json() : await response.text();
    if (!response.ok) {
      const detail = typeof body === 'object' && body ? body.detail : body;
      throw new ApiError(Array.isArray(detail) ? detail.map((d: { msg: string }) => d.msg).join(' ') : String(detail || response.statusText), response.status);
    }
    return body as T;
  }
  private json<T>(path: string, method: string, data: unknown) {
    return this.call<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  }
  private async wait<T>(job: Job<T>, progress: Progress): Promise<T> {
    while (job.status === 'running') {
      progress(job.message, job.progress);
      await sleep(700);
      job = await this.call<Job<T>>(`/api/jobs/${job.id}`);
    }
    if (job.status === 'failed') throw new ApiError(job.error ?? 'The job failed.', 500);
    progress('Done', 1);
    return job.result as T;
  }

  async status() {
    const status = await this.call<Status>('/api/status');
    if (!status || typeof status !== 'object' || !status.ollama) throw new ApiError('No Textbook Assistant backend at this address.', 404);
    return { ...status, backend: 'local' as const };
  }
  listBooks() { return this.call<BookListItem[]>('/api/books'); }
  async indexBook(file: File, o: IndexOptions, progress: Progress) {
    const form = new FormData();
    form.append('file', file);
    form.append('size', String(o.size)); form.append('overlap', String(o.overlap));
    form.append('strategy', o.strategy); form.append('dense', String(o.dense));
    progress('Uploading PDF…', 0.02);
    const job = await this.call<Job<BookSummary>>('/api/books', { method: 'POST', body: form });
    return this.wait(job, progress);
  }
  getBook(id: string) { return this.call<BookSummary>(`/api/books/${id}`); }
  async deleteBook(id: string) { await this.call(`/api/books/${id}`, { method: 'DELETE' }); }
  pdfUrl(id: string, page: number) { return `${this.base}/api/books/${id}/pdf#page=${page}`; }
  chunks(id: string, offset: number, limit: number, page?: number) {
    return this.call<{ total: number; chunks: Chunk[] }>(`/api/books/${id}/chunks?offset=${offset}&limit=${limit}${page ? `&page=${page}` : ''}`);
  }
  map(id: string) { return this.call<MapData>(`/api/books/${id}/map`); }
  search(id: string, question: string, k: number, method?: Method, project = false) {
    return this.json<SearchResult>(`/api/books/${id}/search`, 'POST', { question, k, method, project });
  }
  compare(id: string, question: string, k: number) { return this.json<Record<string, SearchResult>>(`/api/books/${id}/compare`, 'POST', { question, k }); }
  answer(id: string, question: string, s: AnswerSettings) { return this.json<Answer>(`/api/books/${id}/answer`, 'POST', { question, ...s }); }
  prompt(id: string, question: string, s: AnswerSettings) { return this.json<{ messages: { role: string; content: string }[]; approx_tokens: number }>(`/api/books/${id}/prompt`, 'POST', { question, ...s }); }
  cases(id: string) { return this.call<EvalCase[]>(`/api/books/${id}/eval/cases`); }
  saveCases(id: string, cases: EvalCase[]) { return this.json<EvalCase[]>(`/api/books/${id}/eval/cases`, 'PUT', cases); }
  async generateCases(id: string, count: number, progress: Progress) {
    return this.wait(await this.json<Job<EvalCase[]>>(`/api/books/${id}/eval/generate`, 'POST', { count }), progress);
  }
  async runEval(id: string, request: EvalRequest, progress: Progress) {
    return this.wait(await this.json<Job<EvalRun>>(`/api/books/${id}/eval/runs`, 'POST', request), progress);
  }
  runs(id: string) { return this.call<EvalRun[]>(`/api/books/${id}/eval/runs`); }
}

export type { AnswerReport };
