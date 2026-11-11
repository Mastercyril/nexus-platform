// Private Nexus storage on 13thchamberinc-cinlt.wordpress.com (WordPress.com site 252801881).
// The index page (slug nexus-storage-index) lists the sections; every section is a private parent page and every
// entry is a private child page. All pages stay private (never published). Credential: WPCOM_TOKEN (server only).
//   1. wpBackend  — JSON key/value backend under the "data" section. store.js fails over to it when the Vercel Blob
//                   store (nexus-brain) is suspended (403), so learning, sessions and brain state keep working.
//   2. recallStorage — topic-triggered recall (QGenesis design) from memory_overflow / qai2_knowledge / system_docs:
//                   entries are pulled into the prompt ONLY when the message hits an entry's title or keywords.
import crypto from 'node:crypto';
import * as wp from './wp.js';
import { Conflict } from './conflict.js';

export const STORAGE_SITE = () => process.env.NEXUS_STORAGE_SITE || '252801881';
export const SECTIONS = { memory_overflow: 6, qai2_knowledge: 7, system_docs: 8, data: 9, index: 10 };
const sectionId = (k) => +(process.env['NEXUS_STORAGE_' + k.toUpperCase()] || SECTIONS[k]);
const call = (path, opts = {}) => wp.wp(path, { timeoutMs: 12000, ...opts, site: STORAGE_SITE() });
export const configured = () => wp.configured() && process.env.NEXUS_STORAGE !== 'off';

// ---------------- 1. JSON key/value backend (data section) ----------------
// One private child page per store path. slug = nexus-kv-<readable>-<hash8>; JSON lives in a nexus-json block.
export function kvSlug(path) {
  const h = crypto.createHash('sha256').update(String(path)).digest('hex').slice(0, 8);
  return ('nexus-kv-' + wp.slugify(String(path).replace(/^nexus\//, '').replace(/\.json$/, ''), 70) + '-' + h).replace(/-+/g, '-');
}
const ids = new Map(); // slug -> page id
const cache = new Map(); // path -> { data, etag, at }
const CACHE_MS = +(process.env.NEXUS_WP_CACHE_MS || 60000); // reads only; writes always re-check the live page
async function findPage(path) {
  const slug = kvSlug(path); const id = ids.get(slug);
  const f = '_fields=id,slug,modified,content';
  let page = null;
  if (id) { try { page = await call(`/pages/${id}?context=edit&${f}`); } catch (e) { if (e.wpStatus !== 404) throw e; ids.delete(slug); } }
  if (!page) { const found = await call(`/pages?slug=${encodeURIComponent(slug)}&status=private,draft&context=edit&${f}`); page = Array.isArray(found) ? found[0] : null; }
  if (page) ids.set(slug, page.id);
  return page;
}
const etagOf = (page) => `wp${page.id}:${page.modified}`;
export const wpBackend = {
  kind: 'wordpress-cinlt',
  async getJSON(p) {
    const c = cache.get(p); if (c && Date.now() - c.at < CACHE_MS) return { data: structuredClone(c.data), etag: c.etag };
    const page = await findPage(p); if (!page) return null;
    const data = wp.readBlock(page.content?.raw ?? page.content?.rendered ?? ''); if (data == null) return null;
    const out = { data: data.v ?? data, etag: etagOf(page) };
    cache.set(p, { ...out, at: Date.now() });
    return { data: structuredClone(out.data), etag: out.etag };
  },
  async putJSON(p, data, { ifMatch, create } = {}) {
    cache.delete(p);
    const page = await findPage(p);
    if (create && page) throw new Conflict('exists');
    if (ifMatch && (!page || etagOf(page) !== ifMatch)) throw new Conflict('etag mismatch');
    const json = JSON.stringify({ path: p, v: data });
    if (json.length > 90000) throw Object.assign(new Error(`state for ${p} exceeds 90 KB`), { status: 413 });
    const content = `<!-- wp:paragraph --><p>Nexus storage entry <code>${wp.escapeHtml(p)}</code> (private, written by the Nexus server).</p><!-- /wp:paragraph -->` + wp.writeBlock('', { path: p, v: data });
    const saved = page
      ? await call(`/pages/${page.id}`, { method: 'POST', body: { content } })
      : await call('/pages', { method: 'POST', body: { status: 'private', parent: sectionId('data'), slug: kvSlug(p), title: 'nexus-kv: ' + p, content } });
    ids.set(kvSlug(p), saved.id);
    const etag = etagOf(saved);
    cache.set(p, { data: structuredClone(data), etag, at: Date.now() });
    return { etag };
  },
  async del(p) { cache.delete(p); const page = await findPage(p).catch(() => null); if (page) await call(`/pages/${page.id}?force=true`, { method: 'DELETE' }).catch(() => {}); },
  async list(prefix) {
    const out = [];
    for (let pg = 1; pg <= 10; pg++) {
      const rows = await call(`/pages?parent=${sectionId('data')}&status=private&per_page=100&page=${pg}&search=${encodeURIComponent('nexus-kv: ' + prefix)}&_fields=id,title`).catch(() => []);
      for (const r of rows || []) { const t = wp.decodeEntities(r.title?.rendered || '').replace(/^nexus-kv:\s*/, ''); if (t.startsWith(prefix)) out.push(t); }
      if (!rows || rows.length < 100) break;
    }
    return out;
  },
  _reset() { ids.clear(); cache.clear(); },
};

// ---------------- 2. topic-triggered recall ----------------
const RECALL_SECTIONS = ['qai2_knowledge', 'system_docs', 'memory_overflow'];
const STOP = new Set('the and for with that this what from your have about into when where which there their them they then than will would could should just like also only more most some such very please tell explain does make made using used use show give need want know nexus qai2'.split(' '));
const words = (s) => (String(s || '').toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) || []).filter((w) => !STOP.has(w));
export function stripHtml(html) {
  return wp.decodeEntities(String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<\/(p|li|h\d|pre|div)>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();
}
// "Keywords: a, b, c" or "Triggers: ..." line inside an entry adds recall triggers beyond the title words.
export function toEntry(section, page) {
  const title = stripHtml(page.title?.raw || page.title?.rendered || '');
  const text = stripHtml(page.content?.raw ?? page.content?.rendered ?? '');
  const kw = (text.match(/^(?:keywords|triggers)\s*:\s*(.+)$/im) || [])[1] || '';
  const keywords = [...new Set([...kw.toLowerCase().split(/[,;]+/).map((s) => s.trim()).filter(Boolean)])];
  return { id: page.id, section, title, text, keywords, titleWords: words(title), modified: page.modified };
}
let loaded = null; // { at, entries }
const LOAD_MS = () => +(process.env.NEXUS_STORAGE_CACHE_MS || 10 * 60e3);
export async function loadStorage({ force = false } = {}) {
  if (!configured()) return [];
  if (!force && loaded && Date.now() - loaded.at < LOAD_MS()) return loaded.entries;
  const parents = RECALL_SECTIONS.map(sectionId).join(',');
  const rows = await call(`/pages?parent=${parents}&status=private&per_page=100&context=edit&_fields=id,title,content,modified,parent`);
  const bySection = Object.fromEntries(RECALL_SECTIONS.map((k) => [sectionId(k), k]));
  const entries = (rows || []).filter((r) => !String(r.title?.raw || r.title?.rendered || '').startsWith('nexus-kv:')).map((r) => toEntry(bySection[r.parent] || 'qai2_knowledge', r));
  loaded = { at: Date.now(), entries };
  return entries;
}
export function _setStorage(entries) { loaded = entries ? { at: Date.now(), entries: entries.map((e) => (e.titleWords ? e : { ...e, titleWords: words(e.title), keywords: e.keywords || [] })) } : null; }
// Score: keyword phrase hit 4, title-word hit 3, body-word overlap 0.25 (capped). Gate: needs a keyword or title hit.
export function selectStorage(entries, query, { k = 3, maxChars = 900 } = {}) {
  const q = String(query || '').toLowerCase(); const qw = new Set(words(q));
  if (!qw.size) return [];
  const scored = [];
  for (const e of entries || []) {
    const kwHits = e.keywords.filter((x) => x && (x.includes(' ') ? q.includes(x) : qw.has(x)));
    const tHits = e.titleWords.filter((w) => qw.has(w));
    if (!kwHits.length && !tHits.length) continue;
    const body = new Set(words(e.text)); let ov = 0; for (const w of qw) if (body.has(w)) ov++;
    scored.push({ e, score: kwHits.length * 4 + tHits.length * 3 + Math.min(3, ov * 0.25), triggers: [...kwHits, ...tHits] });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, k).map(({ e, score, triggers }) => ({
    id: e.id, section: e.section, title: e.title, score: +score.toFixed(2), triggers: [...new Set(triggers)].slice(0, 6),
    text: e.text.replace(/^(?:keywords|triggers)\s*:.*$/gim, '').trim().slice(0, maxChars),
  }));
}
export async function recallStorage(query, opts = {}) {
  const entries = await loadStorage();
  return selectStorage(entries, query, opts);
}
// health probe for /api/runner?op=storage — never returns credential material
export async function storageStatus() {
  if (!configured()) return { configured: false, ok: false };
  const t0 = Date.now();
  try {
    const idx = await call(`/pages/${sectionId('index')}?context=edit&_fields=id,slug,status`);
    const entries = await loadStorage({ force: true });
    return { configured: true, ok: true, site: STORAGE_SITE(), index: { id: idx.id, slug: idx.slug, status: idx.status }, entries: entries.length, by_section: entries.reduce((a, e) => ((a[e.section] = (a[e.section] || 0) + 1), a), {}), ms: Date.now() - t0 };
  } catch (e) { return { configured: true, ok: false, site: STORAGE_SITE(), status: e.wpStatus || 0, code: e.wpCode || 'error', ms: Date.now() - t0 }; }
}
