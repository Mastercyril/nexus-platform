// WordPress.com REST client for the Nexus data center (site 181585120, 13thchamberinc.wordpress.com).
// Server-side only. Credentials come from env vars and never leave this function.
//   Preferred: WPCOM_TOKEN  = WordPress.com OAuth2 bearer token (app from developer.wordpress.com/apps, scope "global" or "posts")
//   Alternate: WPCOM_USER + WPCOM_APP_PASSWORD = WordPress.com Application Password (HTTP Basic)
//   Optional : WPCOM_SITE_ID (default 181585120), WPCOM_API_BASE (override, e.g. https://13thchamberinc.wordpress.com/wp-json/wp/v2)
import crypto from 'node:crypto';

export const SITE_ID = process.env.WPCOM_SITE_ID || '181585120';
const BASE = (process.env.WPCOM_API_BASE || `https://public-api.wordpress.com/wp/v2/sites/${SITE_ID}`).replace(/\/$/, '');

export function authHeader() {
  if (process.env.WPCOM_TOKEN) return 'Bearer ' + process.env.WPCOM_TOKEN.trim();
  if (process.env.WPCOM_USER && process.env.WPCOM_APP_PASSWORD) {
    const pw = process.env.WPCOM_APP_PASSWORD.replace(/\s+/g, ''); // app passwords are shown with spaces
    return 'Basic ' + Buffer.from(`${process.env.WPCOM_USER}:${pw}`).toString('base64');
  }
  return null;
}
export const configured = () => !!authHeader();

export class WPError extends Error {
  constructor(status, code, msg) { super(msg || `WordPress HTTP ${status}`); this.wpStatus = status; this.wpCode = code || 'wp_error'; }
}

// site: optional WordPress.com site id (e.g. 252801881 for the private cinlt storage site). Default = SITE_ID.
export const siteBase = (site) => (site ? `https://public-api.wordpress.com/wp/v2/sites/${site}` : BASE);
export async function wp(path, { method = 'GET', body, timeoutMs = 20000, site } = {}) {
  const auth = authHeader();
  if (!auth) throw new WPError(503, 'not_configured', 'WordPress credential not configured');
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(siteBase(site) + path, {
      method, signal: ac.signal,
      headers: { Authorization: auth, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new WPError(r.status, data.code, data.message);
    return data;
  } catch (e) {
    if (e instanceof WPError) throw e;
    throw new WPError(504, e.name === 'AbortError' ? 'timeout' : 'network', String(e.message || e));
  } finally { clearTimeout(t); }
}

// ---------- JSON blocks inside page / post content ----------
// Every function page and every record carries ONE <pre class="... nexus-json ..."> block (a native Preformatted block).
const BLOCK_RE = /(<pre\b[^>]*\bclass=["'][^"']*\bnexus-json\b[^"']*["'][^>]*>)([\s\S]*?)(<\/pre>)/i;

const NAMED = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ', ldquo: '"', rdquo: '"', lsquo: "'", rsquo: "'", ndash: '-', mdash: '-' };
export function decodeEntities(s) {
  return String(s)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&#(\d+);/g, (_, d) => { const c = +d; if (c === 8220 || c === 8221 || c === 8243) return '"'; if (c === 8216 || c === 8217 || c === 8242) return "'"; if (c === 8211 || c === 8212) return '-'; return String.fromCodePoint(c); })
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m);
}
export const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function readBlock(html) {
  const m = BLOCK_RE.exec(html || '');
  if (!m) return null;
  try { return JSON.parse(decodeEntities(m[2].replace(/<[^>]+>/g, '')).trim()); } catch { return null; }
}
export function writeBlock(html, obj) {
  const inner = escapeHtml(JSON.stringify(obj, null, 1));
  if (BLOCK_RE.test(html || '')) return html.replace(BLOCK_RE, (_, a, __, c) => a + inner + c);
  // No block yet: append a native Preformatted block.
  return (html || '') + `\n<!-- wp:preformatted {"className":"nexus-json"} -->\n<pre class="wp-block-preformatted nexus-json">${inner}</pre>\n<!-- /wp:preformatted -->\n`;
}

// ---------- function pages (state) ----------
const pageCache = new Map(); // slug -> id
export async function getPage(slug) {
  let id = pageCache.get(slug);
  let page;
  if (id) page = await wp(`/pages/${id}?context=edit&_fields=id,slug,status,content,modified`);
  else {
    const found = await wp(`/pages?slug=${encodeURIComponent(slug)}&status=private,draft,publish&context=edit&_fields=id,slug,status,content,modified`);
    page = Array.isArray(found) ? found[0] : null;
    if (!page) throw new WPError(404, 'page_missing', `Function page "${slug}" not found. Create it from wp-inc/ first.`);
    pageCache.set(slug, page.id);
  }
  const raw = page.content?.raw ?? page.content?.rendered ?? '';
  return { id: page.id, slug: page.slug, status: page.status, raw, state: readBlock(raw) || {}, modified: page.modified };
}
export async function putPageState(page, state) {
  state.updated = new Date().toISOString();
  let json = JSON.stringify(state);
  if (json.length > 60000) throw new WPError(413, 'state_too_big', `state for ${page.slug} exceeds 60 KB; trim lists`);
  const content = writeBlock(page.raw, state);
  await wp(`/pages/${page.id}`, { method: 'POST', body: { content } });
  page.raw = content; page.state = state;
  return page;
}

// ---------- long-term memory pages (one PRIVATE page per user) ----------
// Each user's durable memory lives in a private WordPress page:
//   slug  nexus-mem-<user>   (e.g. nexus-mem-u-1a2b3c4d5e6f)
//   title "NEXUS Memory · <user>"
// The page content is a human-readable summary plus ONE nexus-json Preformatted
// block: { v: 1, user, memories: [ ...memory records... ] }. Existing native
// WordPress features only — REST API, private pages, Preformatted blocks — no
// custom plugin required. The Nexus server upserts records by nexus id and
// keeps the JSON under ~50 KB (oldest non-critical memories roll off first).
export const memoryPageSlug = (user) => 'nexus-mem-' + slugify(user, 60);
const MEM_PAGE_MAX = 50000;

const MEM_FIELDS = ['kind', 'topic', 'source', 'summary', 'details', 'importance', 'tags', 'next_actions', 'strength', 'recall_count', 'prev_hash', 'hash', 'ts', 'deprecated', 'last_reinforced'];

async function findPageBySlug(slug) {
  const found = await wp(`/pages?slug=${encodeURIComponent(slug)}&status=private,draft,publish&context=edit&_fields=id,slug,status,content,modified`);
  const page = Array.isArray(found) ? found[0] : null;
  if (page) pageCache.set(slug, page.id);
  return page;
}

// Fetch (or lazily create) a user's memory page. Returns { id, raw, memories }.
// New child pages are parented under the "nexus-memory" data-center page when it exists.
export async function getMemoryPage(user, { create = true } = {}) {
  const slug = memoryPageSlug(user);
  let page = await findPageBySlug(slug).catch(() => null);
  if (!page) {
    if (!create) return null;
    const body = { v: 1, user, memories: [] };
    let parent = parseInt(process.env.WPCOM_MEMORY_PARENT || '', 10);
    if (!parent) { const p = await findPageBySlug('nexus-memory').catch(() => null); parent = p?.id || 0; }
    const post = await wp('/pages', {
      method: 'POST',
      body: {
        status: 'private',
        title: `NEXUS Memory · ${user}`,
        slug,
        ...(parent ? { parent } : {}),
        content: `NEXUS long-term memory for user ${user}. Private data-center page (auto-managed by the Nexus Hippocampus).\n<!-- wp:preformatted {"className":"nexus-json"} -->\n<pre class="wp-block-preformatted nexus-json">${escapeHtml(JSON.stringify(body, null, 1))}</pre>\n<!-- /wp:preformatted -->`,
      },
    }).catch(async (e) => {
      if (e.wpStatus !== 400 && e.wpStatus !== 409) throw e; // slug conflict -> someone else just created it
      const again = await findPageBySlug(slug);
      if (!again) throw e;
      return again;
    });
    page = post && post.content ? post : await findPageBySlug(slug);
    if (!page) throw new WPError(502, 'page_create_failed', `could not create memory page for ${user}`);
  }
  const raw = page.content?.raw ?? page.content?.rendered ?? '';
  const state = readBlock(raw) || { v: 1, user, memories: [] };
  if (!Array.isArray(state.memories)) state.memories = [];
  return { id: page.id, slug, raw, state };
}

// Insert or reinforce one memory record on the user's page. Returns the page id.
export async function upsertMemoryPage(user, rec) {
  if (!rec?.id || !rec.summary) return null;
  const page = await getMemoryPage(user);
  const state = page.state;
  const entry = { nexus_id: rec.id };
  for (const f of MEM_FIELDS) if (rec[f] !== undefined) entry[f] = rec[f];
  const hit = state.memories.find((m) => m.nexus_id === rec.id);
  if (hit) {
    Object.assign(hit, entry);
    hit.dup_count = (hit.dup_count || 0) + 1;
  } else {
    state.memories.push(entry);
  }
  // keep the JSON block under budget: drop oldest, non-critical, non-profile first
  let json = JSON.stringify(state);
  while (json.length > MEM_PAGE_MAX && state.memories.length > 1) {
    const idx = state.memories.findIndex((m) => m.importance !== 'critical' && m.kind !== 'profile');
    state.memories.splice(idx >= 0 ? idx : 0, 1);
    json = JSON.stringify(state);
  }
  state.updated = new Date().toISOString();
  state.v = 1; state.user = user;
  const content = writeBlock(page.raw, state);
  await wp(`/pages/${page.id}`, { method: 'POST', body: { content } });
  return page.id;
}

// All memories stored on a user's page (empty array when the page does not exist).
export async function listMemoryPage(user, limit = 100) {
  const page = await getMemoryPage(user, { create: false }).catch(() => null);
  if (!page) return [];
  return page.state.memories.slice(-Math.min(500, limit)).map((m) => ({ ...m, id: m.nexus_id || 'wp-' + m.nexus_id, wp_page: page.id }));
}

// ---------- taxonomies ----------
const termCache = new Map();
export async function termId(taxonomy, slug, { create = true } = {}) {
  const key = taxonomy + ':' + slug;
  if (termCache.has(key)) return termCache.get(key);
  const found = await wp(`/${taxonomy}?slug=${encodeURIComponent(slug)}&_fields=id,slug`);
  if (Array.isArray(found) && found[0]) { termCache.set(key, found[0].id); return found[0].id; }
  if (!create) return null;
  try {
    const t = await wp(`/${taxonomy}`, { method: 'POST', body: { slug, name: slug } });
    termCache.set(key, t.id); return t.id;
  } catch (e) {
    const again = await wp(`/${taxonomy}?slug=${encodeURIComponent(slug)}&_fields=id`);
    if (Array.isArray(again) && again[0]) { termCache.set(key, again[0].id); return again[0].id; }
    throw e;
  }
}

// ---------- records (one PRIVATE post per memory / mutation / dream / finding / log) ----------
export const slugify = (s, max = 48) => String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max);
export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

export async function createRecord(region, record, { user, kind, extraTags = [] } = {}) {
  const cat = await termId('categories', `nexus-${region}`);
  const tags = [];
  if (user) tags.push(await termId('tags', `u-${user}`));
  if (kind) tags.push(await termId('tags', `k-${kind}`));
  for (const t of extraTags.slice(0, 6)) { const s = slugify(t); if (s) tags.push(await termId('tags', s)); }
  const ts = record.ts || new Date().toISOString();
  const body = { v: 1, type: `nexus.${region}`, ...record, ts };
  const post = await wp('/posts', {
    method: 'POST',
    body: {
      status: 'private',
      title: `[nexus-${region}] ${user || 'system'} · ${kind || region} · ${ts}`,
      categories: [cat], tags,
      content: `<!-- wp:preformatted {"className":"nexus-json"} -->\n<pre class="wp-block-preformatted nexus-json">${escapeHtml(JSON.stringify(body))}</pre>\n<!-- /wp:preformatted -->`,
    },
  });
  return { id: post.id, ...body };
}

function parseRecord(p) {
  const raw = p.content?.raw ?? p.content?.rendered ?? '';
  const data = readBlock(raw) || { text: decodeEntities(raw.replace(/<[^>]+>/g, ' ')).trim(), unparsed: true };
  return { id: p.id, date: p.date, ...data };
}

// AND semantics: category (region) AND tag u-<user>. Kind is filtered after fetch (WP ORs ids inside one taxonomy).
export async function listRecords(region, { user, kind, limit = 20, after, search } = {}) {
  const cat = await termId('categories', `nexus-${region}`, { create: false });
  if (!cat) return [];
  const q = new URLSearchParams({ status: 'private', categories: String(cat), per_page: String(Math.min(100, Math.max(1, limit))), orderby: 'date', order: 'desc', context: 'edit', _fields: 'id,date,content' });
  if (user) { const u = await termId('tags', `u-${user}`, { create: false }); if (!u) return []; q.set('tags', String(u)); }
  if (after) q.set('after', after);
  if (search) q.set('search', String(search).slice(0, 200));
  const posts = await wp('/posts?' + q.toString());
  return (Array.isArray(posts) ? posts : []).map(parseRecord).filter((r) => (!kind || r.kind === kind) && (!user || r.user === user));
}

export async function getRecord(id, region) {
  const p = await wp(`/posts/${id}?context=edit&_fields=id,date,status,categories,content`);
  const cat = await termId('categories', `nexus-${region}`, { create: false });
  if (p.status !== 'private' || !cat || !(p.categories || []).includes(cat)) return null;
  return parseRecord(p);
}
