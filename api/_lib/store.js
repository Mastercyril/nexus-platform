// Nexus state store. Live backend = private Vercel Blob store "nexus-brain" (BLOB_READ_WRITE_TOKEN injected by the
// project connection). Every brain region (function page) keeps its JSON state in nexus/pages/<slug>.json, seeded from the
// nexus-json block of the matching WordPress page. Records (memories, profiles, logs, mutations, dreams, findings) live in
// per-user / per-region JSON files. Optional WordPress mirror: if WPCOM_TOKEN exists, page states are also pushed to
// the private pages on 13thchamberinc.wordpress.com. Without Blob (tests / local) an in-memory backend is used.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { REGIONS } from './feeds.js';

export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const now = () => new Date().toISOString();
let SEED = null;
function seed() {
  if (!SEED) { try { SEED = JSON.parse(fs.readFileSync(new URL('./seed.json', import.meta.url), 'utf8')); } catch { SEED = {}; } }
  return SEED;
}

// ---------------- raw backends: getJSON(path) -> {data, etag}|null ; putJSON(path, data, {ifMatch, create}) ----------------
import { Conflict } from './conflict.js';
import { wpBackend, configured as storageConfigured } from './cinlt.js';
export { Conflict };

const mem = new Map(); let memSeq = 0;
const memoryBackend = {
  kind: 'memory',
  async getJSON(p) { const v = mem.get(p); return v ? { data: JSON.parse(v.body), etag: v.etag } : null; },
  async putJSON(p, data, { ifMatch, create } = {}) {
    const cur = mem.get(p);
    if (create && cur) throw new Conflict('exists');
    if (ifMatch && (!cur || cur.etag !== ifMatch)) throw new Conflict('etag mismatch');
    const etag = 'm' + (++memSeq); mem.set(p, { body: JSON.stringify(data), etag }); return { etag };
  },
  async del(p) { mem.delete(p); },
  async list(prefix) { return [...mem.keys()].filter((k) => k.startsWith(prefix)); },
  _reset() { mem.clear(); },
};

let blobMod = null;
async function blob() { if (!blobMod) blobMod = await import('@vercel/blob'); return blobMod; }
// nexus-brain returns 403 when the store is suspended. That must not take memory or chat down.
export function isBlobDenied(e) {
  if (!e) return false;
  const status = Number(e.status ?? e.statusCode);
  if (status === 403) return true;
  const blob = `${e.name || ''} ${e.code || ''} ${e.message || ''}`;
  return /\b403\b/.test(blob) || /access denied|forbidden|store.?suspended|limits exceeded/i.test(blob);
}
function blobUnavailable() { return Object.assign(new Error('blob store unavailable'), { status: 503, blobDenied: true }); }
const blobBackend = {
  kind: 'vercel-blob',
  async getJSON(p) {
    const { get } = await blob();
    let r;
    try { r = await get(p, { access: 'private', useCache: false }); }
    catch (e) {
      if (/not.?found/i.test(`${e.name || ''}${e.message || ''}`)) return null;
      if (isBlobDenied(e)) throw blobUnavailable();
      throw e;
    }
    if (r && r.statusCode === 403) throw blobUnavailable();
    if (!r || r.statusCode !== 200) return null;
    const text = await new Response(r.stream).text();
    try { return { data: JSON.parse(text), etag: String(r.blob.etag || '').replace(/^W\//, '') }; } catch { return null; }
  },
  async putJSON(p, data, { ifMatch, create } = {}) {
    const { put } = await blob();
    const opts = { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 };
    if (ifMatch) opts.ifMatch = ifMatch; else if (!create) opts.allowOverwrite = true;
    try { const r = await put(p, JSON.stringify(data), opts); return { etag: r.etag }; }
    catch (e) {
      if (/precondition|already exists|exists/i.test(`${e.name || ''} ${e.message || ''}`)) throw new Conflict(e.message);
      if (isBlobDenied(e)) throw blobUnavailable();
      throw e;
    }
  },
  async del(p) { const { del } = await blob(); try { await del(p); } catch {} },
  async list(prefix) {
    const { list } = await blob(); const out = []; let cursor;
    try {
      do { const r = await list({ prefix, cursor, limit: 1000 }); out.push(...r.blobs.map((b) => b.pathname)); cursor = r.hasMore ? r.cursor : null; } while (cursor);
    } catch (e) { if (isBlobDenied(e)) throw blobUnavailable(); throw e; }
    return out;
  },
};
// One-page probe. Does not scan the whole store and never includes credential material.
export async function blobHealth() {
  const configured = !!(process.env.BLOB_READ_WRITE_TOKEN && process.env.NEXUS_STORE !== 'memory');
  if (!configured) return { configured: false, healthy: false, role: 'fallback' };
  try {
    const { list } = await blob();
    await list({ prefix: 'nexus/', limit: 1 });
    return { configured: true, healthy: true, role: 'fallback' };
  } catch (e) {
    const denied = isBlobDenied(e);
    return { configured: true, healthy: false, denied, role: 'fallback', error: denied ? '403' : 'unavailable' };
  }
}

// Failover: the Blob store (nexus-brain) is suspended (403). When Blob denies a call, every store call for the next
// BLOB_DOWN_MS goes to the private WordPress storage site (cinlt "data" section) instead, so learning writes, sessions
// and brain state keep working. NEXUS_STORE=wordpress forces WordPress; NEXUS_STORE=memory forces the test backend.
const BLOB_DOWN_MS = () => +(process.env.NEXUS_BLOB_RETRY_MS || 10 * 60e3);
let blobDownUntil = 0;
export const blobDown = () => blobDownUntil > Date.now();
export function _setBlobDown(v) { blobDownUntil = v ? Date.now() + BLOB_DOWN_MS() : 0; }
const wpOk = () => storageConfigured();
function failover(op) {
  return async (...args) => {
    if (blobDown() && wpOk()) return wpBackend[op](...args);
    try { return await blobBackend[op](...args); }
    catch (e) {
      if (!(e && (e.blobDenied || isBlobDenied(e))) || !wpOk()) throw e;
      blobDownUntil = Date.now() + BLOB_DOWN_MS();
      return wpBackend[op](...args);
    }
  };
}
const failoverBackend = {
  get kind() { return blobDown() && wpOk() ? 'wordpress-cinlt (blob suspended)' : 'vercel-blob'; },
  getJSON: failover('getJSON'), putJSON: failover('putJSON'), del: failover('del'), list: failover('list'),
};
export function backend() {
  const mode = process.env.NEXUS_STORE;
  if (mode === 'memory') return memoryBackend;
  if (mode === 'wordpress' && wpOk()) return wpBackend;
  if (process.env.BLOB_READ_WRITE_TOKEN) return failoverBackend;
  return wpOk() && process.env.VERCEL ? wpBackend : memoryBackend;
}
export const storeKind = () => backend().kind;
export const configured = () => true;
export const _memoryBackend = memoryBackend;

// read-modify-write with optimistic concurrency (ETag). fn(current) returns the new value (or undefined = no write).
export async function update(path, fn, { init = null, tries = 5 } = {}) {
  const b = backend();
  let lastErr = '';
  for (let i = 0; i < tries; i++) {
    const cur = await b.getJSON(path);
    const data = cur ? cur.data : (typeof init === 'function' ? init() : structuredClone(init));
    const next = await fn(data);
    if (next === undefined) return data;
    try { await b.putJSON(path, next, cur ? { ifMatch: cur.etag } : { create: true }); return next; }
    catch (e) { if (!e.conflict) throw e; lastErr = String(e.message).slice(0, 160) + ' [etag ' + (cur?.etag || 'none') + ']'; await new Promise((r) => setTimeout(r, 40 + Math.random() * 120 * (i + 1))); }
  }
  throw Object.assign(new Error('store busy (write conflict) for ' + path + ': ' + lastErr), { status: 503 });
}

// ---------------- function pages (region state) ----------------
const pagePath = (slug) => `nexus/pages/${slug}.json`;
export async function getPage(slug) {
  const cur = await backend().getJSON(pagePath(slug));
  const state = cur ? cur.data : structuredClone(seed()[slug] || {});
  return { slug, state, etag: cur?.etag || null, seeded: !cur };
}
export async function putPageState(page, state) {
  state.updated = now();
  if (JSON.stringify(state).length > 200000) throw Object.assign(new Error(`state for ${page.slug} too big`), { status: 413 });
  try { const r = await backend().putJSON(pagePath(page.slug), state, page.etag ? { ifMatch: page.etag } : {}); page.etag = r.etag; }
  catch (e) { if (!e.conflict) throw e; // someone else wrote: re-apply on fresh copy (last-writer merge of top-level keys we changed)
    await update(pagePath(page.slug), (fresh) => ({ ...fresh, ...state }), { init: () => structuredClone(seed()[page.slug] || {}) }); }
  page.state = state;
  mirrorPage(page.slug, state);
  return page;
}
export async function updatePage(slug, fn) {
  return update(pagePath(slug), async (s) => { const n = await fn(s); if (n === undefined) return undefined; n.updated = now(); return n; }, { init: () => structuredClone(seed()[slug] || {}) })
    .then((st) => { mirrorPage(slug, st); return st; });
}
function mirrorPage(slug, state) {
  if (!process.env.WPCOM_TOKEN) return; // optional WordPress mirror
  import('./wp.js').then(async (wp) => { try { const p = await wp.getPage(slug); await wp.putPageState(p, state); } catch {} }).catch(() => {});
}

// ---------------- records ----------------
const CAP = { memory: 500, profile: 5, vitals: 300, evolution: 200, dreams: 100, research: 200, code: 200 };
const recPath = (region, user) => `nexus/rec/${region}/${user || '_sys'}.json`;
const recentPath = (region) => `nexus/rec/${region}/_recent.json`;
const newId = (region) => `${region.slice(0, 3)}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

export async function createRecord(region, record, { user } = {}) {
  const ts = record.ts || now();
  const rec = { id: newId(region), v: 1, type: `nexus.${region}`, ...record, ts, date: ts, ...(user ? { user } : {}) };
  const cap = CAP[region] || 200;
  await update(recPath(region, user), (arr) => [...arr, rec].slice(-cap), { init: [] });
  if (user) await update(recentPath(region), (arr) => [...arr, rec].slice(-150), { init: [] }).catch(() => {});
  return rec;
}
// newest first, like WP ?orderby=date&order=desc
export async function listRecords(region, { user, kind, limit = 20, after, search, includeDeprecated = false } = {}) {
  const cur = await backend().getJSON(user ? recPath(region, user) : recentPath(region));
  let arr = cur ? cur.data : [];
  if (!user) { const sys = await backend().getJSON(recPath(region, null)); if (sys) arr = [...arr, ...sys.data].sort((a, b) => (a.ts < b.ts ? -1 : 1)); }
  arr = arr.filter((r) => (!kind || r.kind === kind) && (!after || r.ts > after) && (includeDeprecated || !r.deprecated));
  if (search) { const q = String(search).toLowerCase(); arr = arr.filter((r) => JSON.stringify(r).toLowerCase().includes(q)); }
  return arr.slice().reverse().slice(0, limit);
}
export async function getRecord(id, region, user) {
  const all = await listRecords(region, { user, limit: 1000, includeDeprecated: true });
  return all.find((r) => r.id === id) || null;
}
// mutate a user's records in place: fn(arr) -> arr|undefined
export async function updateRecords(region, user, fn) {
  return update(recPath(region, user), fn, { init: [] });
}

// ---------------- locks (atomic create; expired locks taken over with ETag) ----------------
export async function acquireLock(name, ttlMs, runId) {
  const p = `nexus/locks/${name}.json`; const b = backend();
  const val = { run_id: runId, until: Date.now() + ttlMs, at: now() };
  try { await b.putJSON(p, val, { create: true }); return true; } catch (e) { if (!e.conflict) throw e; }
  const cur = await b.getJSON(p);
  if (cur && cur.data.until > Date.now() && cur.data.run_id !== runId) return false;
  try { await b.putJSON(p, val, cur ? { ifMatch: cur.etag } : { create: true }); return true; } catch (e) { if (e.conflict) return false; throw e; }
}
export async function releaseLock(name, runId) {
  const p = `nexus/locks/${name}.json`; const b = backend();
  const cur = await b.getJSON(p); if (cur && cur.data.run_id === runId) await b.putJSON(p, { run_id: null, until: 0, released: now() }, { ifMatch: cur.etag }).catch(() => {});
}

// small KV for runtime state (breaker, last runs)
export const kvGet = async (k, d = null) => (await backend().getJSON(`nexus/kv/${k}.json`))?.data ?? d;
export const kvUpdate = (k, fn, init = {}) => update(`nexus/kv/${k}.json`, fn, { init });

// full export (for mirroring into WordPress by an outside scheduled job)
export async function exportAll() {
  const pages = {};
  for (const r of Object.values(REGIONS)) pages[r.page] = (await getPage(r.page)).state;
  const paths = await backend().list('nexus/rec/');
  const records = {};
  for (const p of paths) { const m = p.match(/^nexus\/rec\/([^/]+)\/(.+)\.json$/); if (!m || m[2] === '_recent') continue; (records[m[1]] ||= {})[m[2]] = (await backend().getJSON(p))?.data || []; }
  const kv = {}; for (const p of await backend().list('nexus/kv/')) kv[p.slice(9, -5)] = (await backend().getJSON(p))?.data;
  return { exported_at: now(), store: storeKind(), pages, records, kv };
}
