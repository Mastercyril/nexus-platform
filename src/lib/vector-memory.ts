/**
 * Local vector memory for Nexus.
 * Feature-hash embeddings (no external API) + cosine retrieval.
 * Works offline in the browser; optional server embedders can replace embed() later.
 */

export const VECTOR_DIM = 256;

export type Vector = number[]; // length VECTOR_DIM, L2-normalized

export type VectorRecord = {
  id: string;
  text: string;
  kind: "fact" | "note" | "convo" | "query";
  ts: number;
  vec: Vector;
};

/** FNV-1a style hash → bucket */
function hashToken(token: string, seed: number): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const STOP = new Set(
  "a an the is are was were be been being and or but if then so of to in on for with at by from as it this that these those i you he she we they my your our their".split(
    " ",
  ),
);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

/** Character n-grams for robustness to typos / short facts */
function ngrams(token: string, n = 3): string[] {
  if (token.length < n) return [token];
  const out: string[] = [];
  for (let i = 0; i <= token.length - n; i++) out.push(token.slice(i, i + n));
  return out;
}

/**
 * Embed text into a fixed-dim unit vector via signed feature hashing.
 * Deterministic, fast, good enough for personal memory retrieval.
 */
export function embed(text: string, dim = VECTOR_DIM): Vector {
  const v = new Float64Array(dim);
  const tokens = tokenize(text);
  if (!tokens.length) {
    const empty = new Array(dim).fill(0);
    empty[0] = 1;
    return empty;
  }

  // Unigrams + char n-grams
  for (const tok of tokens) {
    const base = STOP.has(tok) ? 0.25 : 1;
    const pieces = [tok, ...ngrams(tok, 3)];
    for (const p of pieces) {
      const h = hashToken(p, 0);
      const sign = hashToken(p, 1) & 1 ? 1 : -1;
      const idx = h % dim;
      const w = (p === tok ? 1 : 0.35) * base;
      v[idx] += sign * w;
    }
  }
  // Word bigrams capture phrases ("favorite color", "quantum ai")
  for (let i = 0; i < tokens.length - 1; i++) {
    const bg = tokens[i] + "_" + tokens[i + 1];
    const h = hashToken(bg, 2);
    const sign = hashToken(bg, 3) & 1 ? 1 : -1;
    v[h % dim] += sign * 1.15;
  }

  // L2 normalize
  let norm = 0;
  for (let i = 0; i < dim; i++) norm += v[i] * v[i];
  norm = Math.sqrt(norm) || 1;
  const out: number[] = new Array(dim);
  for (let i = 0; i < dim; i++) out[i] = v[i] / norm;
  return out;
}

export function cosine(a: Vector, b: Vector): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

export function indexTexts(
  items: { id: string; text: string; kind: VectorRecord["kind"]; ts?: number }[],
): VectorRecord[] {
  return items
    .filter((it) => it.text.trim())
    .map((it) => ({
      id: it.id,
      text: it.text.trim().slice(0, 8000),
      kind: it.kind,
      ts: it.ts || Date.now(),
      vec: embed(it.text),
    }));
}

export type SearchHit = { id: string; text: string; kind: VectorRecord["kind"]; score: number; ts: number };

/** Top-k nearest memories by cosine similarity. */
export function searchVectors(query: string, records: VectorRecord[], k = 6, minScore = 0.08): SearchHit[] {
  if (!query.trim() || !records.length) return [];
  const q = embed(query);
  const scored = records.map((r) => ({
    id: r.id,
    text: r.text,
    kind: r.kind,
    ts: r.ts,
    score: cosine(q, r.vec),
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored.filter((h) => h.score >= minScore).slice(0, k);
}

/** Build a prompt block from retrieval hits. */
export function vectorContextBlock(hits: SearchHit[], slot?: number): string {
  if (!hits.length) return "";
  const lines = hits.map((h, i) => `${i + 1}. (${h.kind}, sim=${h.score.toFixed(2)}) ${h.text}`);
  const head = slot != null ? `Vector memory (slot ${slot}) — most relevant recalls:` : "Vector memory — most relevant recalls:";
  return `\n\n${head}\n${lines.join("\n")}`;
}
