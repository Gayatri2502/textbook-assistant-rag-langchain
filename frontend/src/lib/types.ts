export type Method = 'lexical' | 'dense' | 'hybrid';
export type AnswerMode = 'extractive' | 'generated';

export interface IndexOptions {
  size: number;
  overlap: number;
  strategy: 'recursive' | 'fixed' | 'parent-child';
  dense: boolean;
  separators?: string[];
}

export interface BookListItem {
  id: string;
  name: string;
  pages: number;
  created_at?: number;
  dense?: boolean;
}

export interface BookSummary extends BookListItem {
  text_pages: number;
  chunks: number;
  methods: Method[];
  default_method: Method;
  embedding: { model: string; dimensions: number } | null;
  vocabulary: number;
  options: IndexOptions;
  timings?: Record<string, number>;
}

export interface Chunk {
  id: number;
  page: number;
  text: string;
  start: number;
  end: number;
  parent: [number, number] | null;
}

export interface Match extends Chunk {
  excerpt: string;
  score: number;
  signals: { bm25: number; bm25_rank: number | null; cosine: number | null; dense_rank: number | null };
}

export interface SearchResult {
  method: Method;
  matches: Match[];
  searched: number;
  query_terms: string[];
  unknown_terms: string[];
  score_label: string;
  latency_ms: number;
  query_point?: number[] | null;
}

export interface Claim {
  heading?: string;
  text: string;
  general?: boolean;
  quote?: string;
  offset?: number;
  chunk?: number;
  page?: number;
  excerpt?: string;
  verified?: boolean;
}

export interface Answer {
  mode: AnswerMode;
  model: string | null;
  status: 'answered' | 'partial' | 'not_found' | 'general_only';
  claims: Claim[];
  rejected: { text: string; reason: string }[];
  missing: string;
  unmatched_terms: string[];
  timings: Record<string, number>;
  passages: Match[];
}

export interface MapData {
  points: { id: number; page: number; x: number; y: number; text: string }[];
  explained_variance: number[];
  space: string;
}

export interface EvalCase {
  id: string;
  question: string;
  expected_pages: number[];
  answerable: boolean;
  source: 'manual' | 'synthetic';
}

export interface RetrievalRow {
  case: string;
  question: string;
  expected: number[];
  retrieved: number[];
  hit: boolean;
  rank: number | null;
  recall: number;
  latency_ms: number;
}

export interface RetrievalReport {
  k: number;
  n: number;
  methods: Record<string, { hit_at_k: number; recall_at_k: number; mrr: number; latency_ms: number; cases: RetrievalRow[] }>;
}

export interface AnswerReport {
  mode: AnswerMode;
  method: Method;
  k: number;
  n: number;
  summary: Record<string, number | null>;
  cases: { case: string; question: string; answerable: boolean; status: string; error: string | null; cited: number;
    cited_pages: number[]; correct_citations: number; verified: number; rejected: number; seconds: number }[];
}

export interface EvalRun {
  id: string;
  kind: 'retrieval' | 'answer';
  created_at: number;
  config: Record<string, unknown> & { k: number; methods: Method[]; index?: IndexOptions; mode?: AnswerMode };
  result: RetrievalReport | AnswerReport;
}

export interface Job<T = unknown> {
  id: string;
  status: 'running' | 'done' | 'failed';
  progress: number;
  message: string;
  result: T | null;
  error: string | null;
}

export interface Status {
  backend: 'local' | 'browser';
  ollama: { running: boolean; answer_ready: boolean; embed_ready: boolean; answer_model: string; embed_model: string };
}

export interface AnswerSettings {
  method?: Method;
  k: number;
  mode: AnswerMode;
  temperature: number;
  max_tokens: number;
  allow_general: boolean;
  verify: boolean;
}
