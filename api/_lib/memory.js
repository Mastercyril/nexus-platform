// Hippocampus: LAM-schema memories with strength, reinforcement on recall, decay/deprecation (ported from the
// QAI2 v16 consciousness buffer: exponential half-life decay x entropy penalty) and dedupe.
import { createRecord, listRecords, updateRecords, sha256, kvGet, kvUpdate } from './store.js';
import * as wp from './wp.js';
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

// write with dedupe: a near-identical memory reinforces the existing one instead of creating a copy.
// The Blob store is the fast cache; if it is unavailable (403 / misconfigured token) the memory is
// still written durably to the user's private WordPress memory page, so long-term memory keeps working.
export async function writeMemory(user, m) {
  const mem = normalizeMemory(m);
  if (!mem) throw Object.assign(new Error('memory needs a summary'), { status: 400 });
  let dupOf = null;
  try {
    await updateRecords('memory', user, (arr) => {
      const hit = arr.slice(-200).reverse().find((x) => !x.deprecated && isSameMemory(x.summary, mem.summary));
      if (!hit) return undefined;
      dupOf = hit; hit.strength = +Math.min(1, effectiveStrength(hit) + 0.15).toFixed(4); hit.last_reinforced = new Date().toISOString();
      hit.dup_count = (hit.dup_count || 0) + 1; if (mem.summary.length > hit.summary.length && mem.summary.length <= 300) hit.summary = mem.summary; /* keep the richer wording */ if (IMPORTANCE.indexOf(mem.importance) > IMPORTANCE.indexOf(hit.importance)) hit.importance = mem.importance;
      return arr;
    });
  } catch (e) { /* Blob cache unavailable — continue with the WordPress page */ }
  if (dupOf) {
    mirrorMemory(user, dupOf).catch(() => {}); // keep the durable page in sync
    return { ...dupOf, deduped: true };
  }
  let rec = null;
  try {
    const [last] = await listRecords('memory', { user, limit: 1, includeDeprecated: true });
    const prev_hash = last?.hash || '0'.repeat(64);
    const hash = sha256(prev_hash + mem.summary + mem.details);
    rec = await createRecord('memory', { ...mem, strength: INIT_STRENGTH[mem.importance], recall_count: 0, prev_hash, hash }, { user });
  } catch (e) {
    // Blob store down: build the record locally so it still reaches the WordPress page
    const prev_hash = '0'.repeat(64);
    const hash = sha256(prev_hash + mem.summary + mem.details);
    rec = { id: 'm-' + hash.slice(0, 12), ...mem, strength: INIT_STRENGTH[mem.importance], recall_count: 0, prev_hash, hash, ts: new Date().toISOString(), store: 'wordpress' };
  }
  const wp_id = await mirrorMemory(user, rec); // durable WordPress page copy (no-op unless WPCOM credentials are set)
  return wp_id ? { ...rec, wp_id, wp_page: wp_id } : rec;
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

// ---------- recall on need (QGenesis LAM-Router: load_memory -> rank_context -> inject_project_recall) ----------
// Long-term memories stay in storage and are only pulled into the prompt when the turn needs them:
//   1. explicit recall intent ("remember", "last time", "what did I ...", "about me", "my project"...), or
//   2. a QGenesis topic trigger fires (e.g. "training"/"notebook" -> Colab memories, "qsam" -> QGenesis memories), or
//   3. real keyword overlap between the query and the memory (topic, summary, tags).
// Profile memories (identity) are always allowed. Rules can be overridden by the nexus-memories page state (recall_rules).
export const RECALL_DEFAULTS = {
  gate: true, candidates: 120, top_k: 6, min_overlap: 1,
  prefer_recent: true, prefer_high_importance: true, prefer_project_specific_context: true,
  always_include: ['profile'],
  topic_priorities: ['QGenesis', 'QAI2', 'Cyril-QAI', 'QuantumAI', 'Google Colab', 'Tavus integration', 'Ollama bridge', 'IBM Quantum', 'QSAM', 'site evolution metrics'],
  // "Inject X recall when user references Y" (qgenesis.py LAM entries + LAM-Router routing_rules)
  triggers: [
    { topic: 'Google Colab', when: ['colab', 'notebook', 'ipynb', 'training', 'train', 'fine-tune', 'finetune', 'experiment', 'export', 'prototype'], match: ['colab', 'notebook', 'training', 'experiment'] },
    { topic: 'QGenesis', when: ['qgenesis', 'q genesis', 'q-genesis', 'qsam', 'lam memory'], match: ['qgenesis', 'q genesis', 'q-genesis', 'qsam'] },
    { topic: 'QAI2 runtime', when: ['qai2', 'ollama', 'modal', 'runtime', 'local model', 'inference', 'gguf'], match: ['qai2', 'ollama', 'modal', 'runtime'] },
    { topic: 'Cyril-QAI', when: ['cyril-qai', 'cyril qai', 'cyrilqai', 'flagship', 'hugging face', 'huggingface'], match: ['cyril-qai', 'cyril qai', 'cyrilqai', 'flagship'] },
    { topic: 'QuantumAI', when: ['quantumai', 'quantum ai'], match: ['quantumai', 'quantum ai'] },
    { topic: 'Tavus integration', when: ['tavus', 'avatar', 'replica', 'persona'], match: ['tavus', 'avatar', 'openai-compatible'] },
    { topic: 'IBM Quantum', when: ['ibm', 'qiskit', 'qpu', 'heron', 'quantum hardware'], match: ['ibm', 'qiskit', 'qpu'] },
    { topic: 'site evolution metrics', when: ['evolution', 'generation', 'fitness', 'metrics', 'mutation'], match: ['evolution', 'fitness', 'metrics', 'generation'] },
  ],
};
const INTENT_RE = /\b(remember|remembered|recall|remind me|don'?t forget|what did (i|we)|did i (tell|say|mention|ask)|you know (that|about|my)|last time|earlier|previously|we (talked|discussed|spoke)|about me|who am i|my (name|project|projects|goal|goals|plan|plans|preference|preferences|work|business|company|app|model|models|ai))\b/i;
const GENERIC = new Set(['what', 'when', 'where', 'which', 'whom', 'whose', 'how', 'why', 'can', 'could', 'would', 'should', 'will', 'shall', 'you', 'your', 'yours', 'are', 'was', 'were', 'been', 'being', 'have', 'had', 'does', 'did', 'doing', 'done', 'not', 'but', 'this', 'these', 'those', 'there', 'here', 'then', 'than', 'them', 'they', 'its', 'just', 'like', 'want', 'need', 'make', 'get', 'got', 'give', 'tell', 'know', 'think', 'please', 'help', 'hey', 'hello', 'thanks', 'thank', 'okay', 'yes', 'yeah', 'now', 'today', 'some', 'any', 'all', 'one', 'more', 'most', 'very', 'really', 'from', 'out', 'too', 'our', 'him', 'she', 'say', 'said', 'let', 'see', 'use', 'new', 'good', 'well', 'way', 'thing', 'things', 'something', 'anything', 'who', 'joke', 'explain', 'write', 'show', 'mean', 'means', 'does', 'goes', 'going', 'come', 'take', 'look', 'work']);
const stem = (w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w);
const keyStems = (s) => new Set([...words(s)].filter((w) => !STOP.has(w) && !GENERIC.has(w)).map(stem));
const memText = (m) => [m.topic, m.summary, (m.tags || []).join(' ')].join(' ').toLowerCase();
const hasTerm = (text, term) => new RegExp('(^|[^a-z0-9])' + term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])').test(text);

export function recallRules(state) {
  const r = { ...RECALL_DEFAULTS, ...(state?.recall_rules || {}) };
  if (Array.isArray(state?.topic_priorities) && state.topic_priorities.length) r.topic_priorities = state.topic_priorities;
  if (!Array.isArray(r.triggers) || !r.triggers.length) r.triggers = RECALL_DEFAULTS.triggers;
  r.candidates = Math.min(500, Math.max(RECALL_DEFAULTS.candidates, +r.candidates || 0)); // gating makes a wide candidate pool cheap
  r.top_k = Math.min(12, Math.max(1, +r.top_k || RECALL_DEFAULTS.top_k));
  return r;
}
// needsRecall: should long-term (non-profile) memory be pulled for this query? Returns why.
export function needsRecall(query, items = [], rules = RECALL_DEFAULTS) {
  const q = String(query || '').toLowerCase();
  const intent = INTENT_RE.test(q);
  const fired = (rules.triggers || []).filter((t) => (t.when || []).some((w) => hasTerm(q, w)));
  const priorities = (rules.topic_priorities || []).filter((p) => hasTerm(q, p));
  const qs = keyStems(q); let overlapHits = 0;
  for (const m of items) { if (m.kind === 'profile' || m.deprecated) continue; const ms = keyStems(memText(m)); for (const x of qs) if (ms.has(x)) { overlapHits++; break; } }
  const reasons = [intent && 'intent', fired.length && 'topic', priorities.length && 'priority', overlapHits && 'overlap'].filter(Boolean);
  return { pull: reasons.length > 0, reasons, intent, triggers: fired.map((t) => t.topic), priorities, overlap_hits: overlapHits };
}
// rank_context + inject_project_recall. Returns { items, gate }. gate=false gives the old always-rank behaviour (search).
export function recallMemories(items, query, { k = 6, rules = RECALL_DEFAULTS, gate = rules.gate !== false } = {}) {
  const now = Date.now(); const live = items.filter((m) => !m.deprecated);
  const qs = keyStems(query); const need = needsRecall(query, live, rules);
  const always = new Set(rules.always_include || ['profile']);
  const browse = !gate || !String(query || '').trim();
  const scored = [];
  for (const m of live) {
    const text = memText(m); const ms = keyStems(text);
    let overlap = 0; for (const x of qs) if (ms.has(x)) overlap++;
    const topicHit = (rules.triggers || []).some((t) => need.triggers.includes(t.topic) && (t.match || []).some((w) => hasTerm(text, w)));
    const prioHit = need.priorities.some((p) => hasTerm(text, p));
    const isProfile = always.has(m.kind);
    const eligible = browse || isProfile || overlap >= (rules.min_overlap || 1) || topicHit || prioHit || need.intent;
    if (!eligible) continue;
    const ageDays = (now - Date.parse(m.ts || now)) / 864e5;
    const score = overlap * 1.5 + (topicHit ? 2.5 : 0) + (prioHit ? 1.5 : 0)
      + (rules.prefer_high_importance === false ? 0.75 : (W[m.importance] ?? 0.5) * 1.5) + effectiveStrength(m, now) * 2
      + (rules.prefer_recent === false ? 0 : Math.max(0, 1 - ageDays / 30))
      + (rules.prefer_project_specific_context !== false && (m.kind === 'project' || (rules.topic_priorities || []).some((p) => hasTerm(text, p))) ? 0.5 : 0)
      + (isProfile ? 5 : 0);
    scored.push({ m, score, why: isProfile ? 'profile' : topicHit ? 'topic' : overlap ? 'overlap' : prioHit ? 'priority' : browse ? 'browse' : 'intent' });
  }
  const top = scored.sort((a, b) => b.score - a.score).slice(0, k);
  return { items: top.map((x) => x.m), why: Object.fromEntries(top.map((x) => [x.m.id, x.why])),
    gate: { gated: !browse, pulled: top.some((x) => x.why !== 'profile'), ...need } };
}
// rank_context step of the LAM-Router (kept for callers that just want the list). Gated by default.
export function rankMemories(items, query, k = 6, opts = {}) { return recallMemories(items, query, { k, ...opts }).items; }

// ---------- durable store: one private WordPress PAGE per user ----------
// Every new memory is upserted into the user's private memory page (slug nexus-mem-<user>) on
// 13thchamberinc.wordpress.com when WPCOM_TOKEN (or WPCOM_USER + WPCOM_APP_PASSWORD) is set.
// Built entirely from existing WordPress features (REST API + private pages + Preformatted JSON
// blocks) — no custom plugin. If the Blob store fails or a user's memory file is empty, recall
// pulls from the WordPress page instead (and restores the Blob file). Never stores secrets.
export const _backup = {
  configured: () => wp.configured(),
  create: (rec, user) => wp.upsertMemoryPage(user, rec),
  list: (user, limit) => wp.listMemoryPage(user, limit),
};
const BACKUP_FIELDS = ['kind', 'topic', 'source', 'summary', 'details', 'importance', 'tags', 'next_actions', 'strength', 'prev_hash', 'hash', 'ts'];
function withTimeout(p, ms) { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('backup timeout')), ms); })]).finally(() => clearTimeout(t)); }
export async function mirrorMemory(user, rec, { timeoutMs = 8000 } = {}) {
  if (!_backup.configured() || !rec?.id || rec.wp_id) return rec?.wp_id || null;
  try {
    const body = { user, nexus_id: rec.id, ...rec }; for (const f of BACKUP_FIELDS) if (rec[f] !== undefined) body[f] = rec[f];
    const pageId = await withTimeout(_backup.create(body, user), timeoutMs);
    if (!pageId) return null;
    await updateRecords('memory', user, (arr) => { const m = arr.find((x) => x.id === rec.id); if (!m) return undefined; m.wp_id = pageId; m.wp_page = pageId; return arr; }).catch(() => {});
    return pageId;
  } catch { return null; } // the cycle's backup step retries anything without wp_id
}
const fromBackup = (r) => ({ ...r, id: r.nexus_id || r.id || 'wp-' + r.wp_page, wp_id: r.wp_page || r.id, from_backup: true });
// load_memory with WordPress fallback + one-time restore of an empty Blob file (at most every 6 h per user)
export async function loadMemories(user, limit = RECALL_DEFAULTS.candidates) {
  let items;
  try { items = await listRecords('memory', { user, limit }); }
  catch (e) { if (!_backup.configured()) throw e; return (await _backup.list(user, Math.min(100, limit)).catch(() => [])).map(fromBackup); }
  if (items.length || !_backup.configured()) return items;
  const key = 'wp-restore-' + user; const flag = await kvGet(key, null).catch(() => null);
  if (flag?.at && Date.now() - Date.parse(flag.at) < 6 * 3600e3) return items;
  await kvUpdate(key, () => ({ at: new Date().toISOString() }), {}).catch(() => {});
  const recs = (await _backup.list(user, Math.min(100, limit)).catch(() => [])).filter((r) => r.summary && !r.unparsed).map(fromBackup);
  if (!recs.length) return items;
  await updateRecords('memory', user, (arr) => (arr.length ? undefined : recs.slice().reverse().map(({ from_backup, ...m }) => ({ ...m, restored_from: 'wordpress' })))).catch(() => {});
  return recs;
}
// cycle step: push memories that never reached WordPress (capped per run)
export async function backupPending(users, { max = 20 } = {}) {
  if (!_backup.configured()) return { skipped: 'WordPress backup not configured (set WPCOM_TOKEN)' };
  let pushed = 0, pending = 0;
  for (const u of users) {
    const items = await listRecords('memory', { user: u, limit: 500 });
    for (const m of items.filter((x) => !x.wp_id).reverse()) { pending++; if (pushed >= max) continue; if (await mirrorMemory(u, m)) pushed++; }
  }
  return { pushed, pending: pending - pushed };
}
