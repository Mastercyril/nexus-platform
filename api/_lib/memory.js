// Hippocampus: LAM-schema memories with strength, reinforcement on recall, decay/deprecation (ported from the
// QAI2 v16 consciousness buffer: exponential half-life decay x entropy penalty) and dedupe.
import { createRecord, listRecords, updateRecords, sha256 } from './store.js';
import { KINDS, IMPORTANCE } from './feeds.js';
import { similarity } from './antiloop.js';

const clip = (s, n) => String(s ?? '').slice(0, n);
export const HALF_LIFE_DAYS = { low: 3, medium: 14, high: 60, critical: Infinity };
export const INIT_STRENGTH = { low: 0.35, medium: 0.5, high: 0.75, critical: 1 };
export const DEPRECATE_BELOW = 0.08;

export function normalizeMemory(m = {}) {
  const kind = KINDS.includes(m.kind) ? m.kind : 'memory';
  const importance = IMPORTANCE.includes(m.importance) ? m.importance : 'medium';
  const tags = (Array.isArray(m.tags) ? m.tags : []).map((t) => clip(t, 40)).filter(Boolean).slice(0, 8);
  const next = (Array.isArray(m.next_actions) ? m.next_actions : []).map((t) => clip(t, 200)).filter(Boolean).slice(0, 5);
  const summary = clip(m.summary || m.text, 600).trim();
  if (!summary) return null;
  return { kind, topic: clip(m.topic || 'general', 80), source: clip(m.source || 'nexus-chat', 60), summary, details: clip(m.details, 3000), importance, tags, next_actions: next };
}
const words = (s) => new Set(String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || []);
function wordJaccard(a, b) { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); }
const STOP = new Set(['the', 'and', 'user', 'users', 'that', 'with', 'for', 'has', 'his', 'her', 'their', 'into', 'about', 'also', 'interest', 'interested', 'mentioned']);
const core = (s) => new Set([...words(s)].filter((w) => !STOP.has(w)));
// share of the shorter summary's key words found in the longer one ("Joseph builds quantum AI" vs "Joseph builds quantum AI and explores ...")
function containment(a, b) { const A = core(a), B = core(b); const [s, l] = A.size <= B.size ? [A, B] : [B, A]; if (s.size < 2) return 0; let i = 0; for (const x of s) if (l.has(x)) i++; return i / s.size; }
export const isSameMemory = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase() || wordJaccard(a, b) >= 0.6 || similarity(a, b) >= 0.55 || containment(a, b) >= 0.8;

// Effective strength now: strength x 2^(-age/halfLife), age measured from the last reinforcement.
export function effectiveStrength(m, nowMs = Date.now()) {
  const s = m.strength ?? INIT_STRENGTH[m.importance] ?? 0.5;
  if (m.kind === 'profile') return Math.max(s, 0.9);
  const hl = HALF_LIFE_DAYS[m.importance] ?? 14; if (hl === Infinity) return s;
  const ageDays = (nowMs - Date.parse(m.last_reinforced || m.ts || nowMs)) / 864e5;
  return s * Math.pow(2, -Math.max(0, ageDays) / hl);
}

// write with dedupe: a near-identical memory reinforces the existing one instead of creating a copy
export async function writeMemory(user, m) {
  const mem = normalizeMemory(m);
  if (!mem) throw Object.assign(new Error('memory needs a summary'), { status: 400 });
  let dupOf = null;
  await updateRecords('memory', user, (arr) => {
    const hit = arr.slice(-200).reverse().find((x) => !x.deprecated && isSameMemory(x.summary, mem.summary));
    if (!hit) return undefined;
    dupOf = hit; hit.strength = +Math.min(1, effectiveStrength(hit) + 0.15).toFixed(4); hit.last_reinforced = new Date().toISOString();
    hit.dup_count = (hit.dup_count || 0) + 1; if (mem.summary.length > hit.summary.length && mem.summary.length <= 300) hit.summary = mem.summary; /* keep the richer wording */ if (IMPORTANCE.indexOf(mem.importance) > IMPORTANCE.indexOf(hit.importance)) hit.importance = mem.importance;
    return arr;
  });
  if (dupOf) return { ...dupOf, deduped: true };
  const [last] = await listRecords('memory', { user, limit: 1, includeDeprecated: true });
  const prev_hash = last?.hash || '0'.repeat(64);
  const hash = sha256(prev_hash + mem.summary + mem.details);
  return createRecord('memory', { ...mem, strength: INIT_STRENGTH[mem.importance], recall_count: 0, prev_hash, hash }, { user });
}

// reinforcement: delta>0 on recall / thumbs-up, delta<0 on thumbs-down. Returns {id: newStrength}
export async function reinforce(user, ids, delta = 0.1) {
  const out = {}; if (!ids?.length) return out; const set = new Set(ids); const ts = new Date().toISOString();
  await updateRecords('memory', user, (arr) => {
    for (const m of arr) if (set.has(m.id)) {
      const e = effectiveStrength(m);
      m.strength = +(delta >= 0 ? Math.min(1, e + delta * (1 - e) * 2) : Math.max(0, e + delta)).toFixed(4);
      m.last_reinforced = ts; if (delta > 0) m.recall_count = (m.recall_count || 0) + 1; else m.penalties = (m.penalties || 0) + 1;
      out[m.id] = m.strength;
    }
    return arr;
  });
  return out;
}

// deprecation pass (cron): weak, unused memories leave recall (kept for audit, never deleted)
export async function deprecateWeak(user, nowMs = Date.now()) {
  let n = 0;
  await updateRecords('memory', user, (arr) => {
    for (const m of arr) if (!m.deprecated && m.kind !== 'profile' && m.importance !== 'critical' && effectiveStrength(m, nowMs) < DEPRECATE_BELOW) { m.deprecated = new Date(nowMs).toISOString(); n++; }
    return n ? arr : undefined;
  });
  return n;
}

const W = { low: 0.25, medium: 0.5, high: 0.8, critical: 1 };
// rank_context step of the LAM-Router: keyword overlap + importance + strength (decayed) + recency; profile always kept
export function rankMemories(items, query, k = 6) {
  const q = words(query); const now = Date.now();
  return items.filter((m) => !m.deprecated).map((m) => {
    const w = words([m.topic, m.summary, (m.tags || []).join(' ')].join(' '));
    let overlap = 0; for (const x of q) if (w.has(x)) overlap++;
    const ageDays = (now - Date.parse(m.ts || now)) / 864e5;
    const score = overlap * 1.5 + (W[m.importance] ?? 0.5) * 1.5 + effectiveStrength(m, now) * 2 + Math.max(0, 1 - ageDays / 30) + (m.kind === 'profile' ? 5 : 0);
    return { m, score };
  }).sort((a, b) => b.score - a.score).slice(0, k).map((x) => x.m);
}
