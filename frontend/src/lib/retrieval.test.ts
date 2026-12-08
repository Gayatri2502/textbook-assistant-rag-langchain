import { describe, expect, it } from 'vitest';
import { BM25, extractiveClaims, fuse, rrf, sentences, splitPage, tokenize } from './retrieval';
import type { Match } from './types';

// The same cases as the Python tests, so both engines stay in step.
describe('retrieval parity with the Python backend', () => {
  it('tokenizes like textbook_assistant.index.tokenize', () => {
    expect(tokenize('The nephrons filter blood')).toEqual(['nephron', 'filter', 'blood']);
  });
  it('splits with exact overlap and full coverage', () => {
    const text = 'One paragraph.\n\nA second paragraph.\n\nThe last one.';
    const spans = splitPage(text, 25, 5, 'recursive', ['\n\n', ' ']);
    expect(spans[0][0]).toBe(0);
    expect(spans.at(-1)![1]).toBe(text.length);
    spans.slice(1).forEach(([start], i) => expect(start).toBe(spans[i][1] - 5));
  });
  it('ranks the page with the rare term first and fuses rankings', () => {
    const docs = ['The heart has four chambers.', 'The glomerulus filters blood in the kidney.', 'Blood carries oxygen.'];
    const bm = new BM25(docs);
    const chunks = docs.map((text, i) => ({ id: i + 1, page: i + 1, text, start: 0, end: text.length, parent: null }));
    expect(fuse('lexical', chunks, bm.scores('glomerulus blood', 3), null, 2)[0].page).toBe(2);
    expect(rrf([1, 2, 3], [3, 1, 4]).order.slice(0, 2)).toEqual([1, 3]);
  });
  it('separates headings and picks the distinctive sentence', () => {
    const excerpt = 'Cardiac muscle\nCardiac muscle cells are striated like skeletal muscle but are branched. Intercalated discs join neighbouring cells and contain gap junctions. Cardiac muscle contracts involuntarily and resists fatigue.';
    expect(sentences(excerpt)[0]).toBe('Cardiac muscle');
    const match = { id: 1, page: 3, text: excerpt, excerpt, start: 0, end: 1, parent: null, score: 1, signals: {} } as unknown as Match;
    const [first] = extractiveClaims('What joins cardiac muscle cells together?', [match]);
    expect(first.quote).toMatch(/^Intercalated discs join/);
    expect(excerpt.slice(first.offset!, first.offset! + first.quote!.length)).toBe(first.quote);
  });
});
