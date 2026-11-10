// Per-person markdown notebooks on 13thchamberinc.wordpress.com.
// One private page per person ("Nexus Memory: <Name>") plus a private index page.
// WordPress is the primary store. Tests without WPCOM credentials use an in-memory
// store when NEXUS_STORE=memory (or NEXUS_NOTEBOOK=memory). Blob is not used here.
import { KINDS, IMPORTANCE } from './feeds.js';
import * as wp from './wp.js';

export const MEMORY_PROTOCOL = 1;
const INDEX_SLUG = 'nexus-person-index';
const SITE = '13thchamberinc.wordpress.com';
const SECRET_RE = /(sk-|hf_|AIza|xai-|gsk_|ghp_|pplx-)[A-Za-z0-9_-]{12,}|\b\d{13,19}\b|password\s*[:=]/i;
const STOP_NAME = new Set(['a', 'an', 'the', 'going', 'trying', 'here', 'there', 'sorry', 'not', 'just', 'fine', 'good', 'ok', 'okay', 'back', 'done', 'sure', 'happy', 'glad', 'interested', 'working', 'looking', 'doing', 'feeling', 'using', 'from', 'with', 'your', 'nexus', 'bot', 'afraid', 'ready', 'able', 'available', 'online', 'offline', 'new', 'old', 'very', 'really', 'still', 'also', 'only', 'well', 'now', 'today', 'confused', 'lost', 'home', 'busy', 'tired', 'sick', 'late', 'early', 'free', 'stuck', 'curious', 'excited', 'worried', 'thinking', 'talking', 'saying', 'asking', 'writing', 'reading', 'testing', 'building', 'making', 'getting', 'coming', 'leaving', 'running', 'waiting', 'hoping', 'wondering', 'sorry']);
const STOP_WORD = new Set(['the', 'and', 'that', 'with', 'for', 'you', 'your', 'this', 'have', 'what', 'about', 'from', 'they', 'just', 'like', 'into', 'user', 'nexus', 'are', 'was', 'were', 'has', 'had', 'not', 'but', 'can', 'could', 'would', 'should', 'will', 'please', 'help']);

const clip = (s, n) => String(s ?? '').slice(0, n);
const safe = (s) => String(s ?? '').replace(/[|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
const capToken = (p) => p.split("'").map((part) => (part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : part)).join("'");

export function canonicalName(input) {
  const raw = String(input || '').trim().replace(/\s+/g, ' ');
  if (!raw || raw.length > 40) return null;
  const parts = raw.split(' ').map((p) => p.replace(/[^A-Za-z'-]/g, '')).filter(Boolean);
  if (!parts.length || parts.length > 3) return null;
  const name = parts.map(capToken).join(' ');
  if (name.length < 2 || name.length > 40) return null;
  return name;
}
export function personSlug(name) {
  const s = wp.slugify(canonicalName(name) || '', 48);
  return s ? `nexus-person-${s}` : null;
}

// Self-identification for any name: "I'm Kris", "remember me, it's Bob", "my name is Maria", "this is Dev".
export function detectIdentity(text) {
  const t = String(text || '').replace(/[’‘]/g, "'");
  const token = "([A-Za-z][A-Za-z'-]{1,39})";
  const patterns = [
    new RegExp(`\\bremember me,?\\s+(?:it'?s|it is|i'?m|i am)\\s+${token}\\b`, 'i'),
    new RegExp(`\\bmy name is\\s+${token}\\b`, 'i'),
    new RegExp(`\\bthis is\\s+${token}\\b`, 'i'),
    new RegExp(`\\bi(?:'m| am)\\s+${token}\\b`, 'i'),
  ];
  for (const re of patterns) {
    const m = re.exec(t);
    if (!m) continue;
    const name = canonicalName(m[1]);
    if (!name || STOP_NAME.has(name.toLowerCase())) continue;
    return { name, explicit: true };
  }
  return null;
}

export function renderNotebook(name, memories = [], turns = []) {
  const memLines = memories.map((m) => `- ${m.ts} | ${safe(m.kind) || 'memory'} | ${safe(m.topic) || 'general'} | ${safe(m.importance) || 'medium'} | ${safe(m.summary)}`).join('\n');
  const turnLines = turns.map((t) => `- ${t.ts} | ${safe(t.summary)}`).join('\n');
  return `# Nexus Memory: ${name}\n\nPrivate per-person notebook for Nexus.\n\n## Memories\n\n${memLines || '_None yet._'}\n\n## Turns\n\n${turnLines || '_None yet._'}\n`;
}
export function parseNotebook(markdown, fallbackName = '') {
  const src = String(markdown || '');
  const memories = [];
  const turns = [];
  let section = '';
  for (const line of src.split('\n')) {
    if (/^##\s+Memories\b/i.test(line)) { section = 'memories'; continue; }
    if (/^##\s+Turns\b/i.test(line)) { section = 'turns'; continue; }
    if (!line.startsWith('- ')) continue;
    if (section === 'memories') {
      const m = /^- (\S+) \| ([^|]*?) \| ([^|]*?) \| ([^|]*?) \| (.*)$/.exec(line);
      if (m && m[5].trim()) memories.push({ ts: m[1], kind: m[2].trim() || 'memory', topic: m[3].trim() || 'general', importance: m[4].trim() || 'medium', summary: m[5].trim() });
    } else if (section === 'turns') {
      const m = /^- (\S+) \| (.*)$/.exec(line);
      if (m && m[2].trim() && m[2].trim() !== '_None yet._') turns.push({ ts: m[1], summary: m[2].trim() });
    }
  }
  const title = /^#\s+Nexus Memory:\s+(.+)$/m.exec(src);
  return { name: (title && title[1].trim()) || fallbackName, markdown: src, memories, turns };
}
const PRE_RE = /<pre\b[^>]*\bnexus-notebook\b[^>]*>([\s\S]*?)<\/pre>/i;
export function extractMarkdown(raw) {
  const html = String(raw || '');
  const m = PRE_RE.exec(html);
  const body = wp.decodeEntities((m ? m[1] : html).replace(/<[^>]+>/g, ''));
  const start = body.search(/^#\s+Nexus Memory/m);
  if (start >= 0) return body.slice(start).trim();
  return m ? body.trim() : '';
}
export function wrapMarkdown(md) {
  return `<!-- wp:preformatted {"className":"nexus-notebook"} -->\n<pre class="wp-block-preformatted nexus-notebook">${wp.escapeHtml(md)}</pre>\n<!-- /wp:preformatted -->`;
}

function renderIndex(index) {
  const people = (index.people || []).map((p) => `- ${safe(p.name)} | ${p.slug} | ${p.id || 0} | ${p.updated || ''} | ${safe(p.link || '')}`).join('\n');
  const sessions = (index.sessions || []).map((s) => `- ${safe(s.user)} | ${safe(s.name)} | ${s.at || ''}`).join('\n');
  return `# Nexus Memory Index\n\nPrivate directory of per-person notebooks.\n\n## People\n\n${people || '_None yet._'}\n\n## Sessions\n\n${sessions || '_None yet._'}\n`;
}
function parseIndex(markdown) {
  const people = [];
  const sessions = [];
  let section = '';
  for (const line of String(markdown || '').split('\n')) {
    if (/^##\s+People\b/i.test(line)) { section = 'people'; continue; }
    if (/^##\s+Sessions\b/i.test(line)) { section = 'sessions'; continue; }
    if (!line.startsWith('- ')) continue;
    const bits = line.slice(2).split(' | ').map((s) => s.trim());
    if (section === 'people' && bits[0] && bits[1] && bits[0] !== '_None yet._') people.push({ name: bits[0], slug: bits[1], id: Number(bits[2]) || null, updated: bits[3] || null, link: bits[4] || null });
    else if (section === 'sessions' && bits[0] && bits[1] && bits[0] !== '_None yet._') sessions.push({ user: bits[0], name: bits[1], at: bits[2] || null });
  }
  return { people, sessions };
}

const local = new Map();
let localSeq = 1000;
let chain = Promise.resolve();
function serial(fn) {
  const run = chain.then(fn, fn);
  chain = run.then(() => {}, () => {});
  return run;
}
export function _reset() { local.clear(); localSeq = 1000; chain = Promise.resolve(); }
function useLocal() { return process.env.NEXUS_NOTEBOOK === 'memory' || (!wp.configured() && process.env.NEXUS_STORE === 'memory'); }
function canStore() { return useLocal() || wp.configured(); }
function failStore(e) {
  if (e?.status) throw e;
  if (e?.wpStatus) {
    const rejected = e.wpStatus === 401 || e.wpStatus === 403;
    throw Object.assign(new Error(rejected ? 'WordPress credential rejected' : `WordPress request failed (${e.wpCode || e.wpStatus})`), { status: rejected ? 503 : 502 });
  }
  throw e;
}

async function loadPage(slug) {
  if (useLocal()) { const p = local.get(slug); return p ? { ...p } : null; }
  if (!wp.configured()) return null;
  try {
    const found = await wp.wp(`/pages?slug=${encodeURIComponent(slug)}&status=private,draft,publish&context=edit&_fields=id,slug,status,link,title,content,modified`);
    const page = Array.isArray(found) ? found[0] : null;
    if (!page) return null;
    const raw = page.content?.raw ?? page.content?.rendered ?? '';
    const title = page.title?.raw || page.title?.rendered || '';
    return { id: page.id, slug: page.slug || slug, link: page.link || `https://${SITE}/?page_id=${page.id}`, title: wp.decodeEntities(String(title).replace(/<[^>]+>/g, '')), markdown: extractMarkdown(raw), modified: page.modified };
  } catch (e) { failStore(e); }
}
async function savePage(page) {
  const markdown = page.markdown;
  if (useLocal()) {
    const id = page.id || ++localSeq;
    const saved = { ...page, id, markdown, link: page.link || `https://${SITE}/?page_id=${id}`, modified: new Date().toISOString() };
    local.set(page.slug, saved);
    return saved;
  }
  const content = wrapMarkdown(markdown);
  try {
    if (page.id) {
      const updated = await wp.wp(`/pages/${page.id}`, { method: 'POST', body: { content, title: page.title, status: 'private' } });
      return { ...page, id: updated.id || page.id, link: updated.link || page.link, markdown, modified: updated.modified };
    }
    let parent = 0;
    try {
      const p = await wp.wp('/pages?slug=nexus-memory&status=private,draft,publish&_fields=id');
      parent = Array.isArray(p) && p[0] ? p[0].id : 0;
    } catch { /* parent page is optional */ }
    const created = await wp.wp('/pages', { method: 'POST', body: { status: 'private', title: page.title, slug: page.slug, content, ...(parent ? { parent } : {}) } });
    return { id: created.id, slug: created.slug || page.slug, link: created.link || `https://${SITE}/?page_id=${created.id}`, title: page.title, markdown, modified: created.modified };
  } catch (e) {
    if (!page.id && (e.wpStatus === 400 || e.wpStatus === 409)) {
      const again = await loadPage(page.slug);
      if (again) return savePage({ ...again, title: page.title, markdown });
    }
    failStore(e);
  }
}
async function loadIndex() {
  if (!canStore()) return { people: [], sessions: [], page: null };
  const page = await loadPage(INDEX_SLUG);
  if (!page) return { people: [], sessions: [], page: null };
  return { ...parseIndex(page.markdown), page };
}
async function saveIndex(index) {
  const saved = await savePage({ ...(index.page || {}), slug: INDEX_SLUG, title: 'Nexus Memory Index', markdown: renderIndex(index) });
  index.page = saved;
  return saved;
}
async function touchPerson(index, name, page) {
  const row = { name, slug: page.slug, id: page.id || null, updated: new Date().toISOString(), link: page.link || null };
  const i = index.people.findIndex((p) => p.slug === page.slug || p.name.toLowerCase() === name.toLowerCase());
  if (i >= 0) index.people[i] = { ...index.people[i], ...row };
  else index.people.push(row);
  await saveIndex(index);
}
async function loadOrCreate(name) {
  const slug = personSlug(name);
  if (!slug) throw Object.assign(new Error('bad person name'), { status: 400 });
  if (!canStore()) throw Object.assign(new Error('WPCOM_TOKEN is not configured'), { status: 503 });
  const existing = await loadPage(slug);
  if (existing) return existing;
  return savePage({ slug, title: `Nexus Memory: ${name}`, markdown: renderNotebook(name, [], []) });
}
function shape(name, page, book) {
  const memories = book.memories || [];
  const turns = book.turns || [];
  const entries = [...memories.map((m) => ({ type: 'memory', ...m })), ...turns.map((t) => ({ type: 'turn', ts: t.ts, summary: t.summary }))]
    .sort((a, b) => String(a.ts).localeCompare(String(b.ts))).slice(-20);
  return {
    name, slug: page.slug, id: page.id || null,
    link: page.link || (page.id ? `https://${SITE}/?page_id=${page.id}` : null),
    markdown: book.markdown && book.markdown.includes('# Nexus Memory:') ? book.markdown : renderNotebook(name, memories, turns),
    memories, turns, entries, updated: page.modified || null,
  };
}

export async function notebookStatus() {
  const configured = wp.configured();
  const wordpress = { configured, reachable: false, site: SITE, site_id: String(wp.SITE_ID) };
  if (!configured) { wordpress.error = 'WPCOM_TOKEN is not configured'; return { wordpress }; }
  try {
    await wp.wp('/pages?per_page=1&context=edit&status=private&_fields=id', { timeoutMs: 8000 });
    wordpress.reachable = true;
  } catch (e) {
    wordpress.error = e.wpStatus === 401 || e.wpStatus === 403 ? 'credential rejected' : 'unreachable';
  }
  return { wordpress };
}

export async function getPerson(name) {
  const personName = canonicalName(name);
  if (!personName) return null;
  if (!canStore()) throw Object.assign(new Error('WPCOM_TOKEN is not configured'), { status: 503 });
  const page = await loadPage(personSlug(personName));
  if (!page) return null;
  return shape(personName, page, parseNotebook(page.markdown, personName));
}
export async function listPeople() {
  if (!canStore()) throw Object.assign(new Error('WPCOM_TOKEN is not configured'), { status: 503 });
  const index = await loadIndex();
  return index.people.map((p) => ({ name: p.name, slug: p.slug, id: p.id || null, updated: p.updated || null, link: p.link || null }));
}

export async function writePersonMemory(name, m = {}) {
  const personName = canonicalName(name);
  if (!personName) throw Object.assign(new Error('bad person name'), { status: 400 });
  const summary = safe(clip(m.summary || m.text, 600));
  if (!summary) throw Object.assign(new Error('memory needs a summary'), { status: 400 });
  if (SECRET_RE.test(`${summary} ${m.topic || ''} ${m.details || ''}`)) throw Object.assign(new Error('refusing to store a secret'), { status: 400 });
  const kind = KINDS.includes(m.kind) ? m.kind : 'memory';
  const importance = IMPORTANCE.includes(m.importance) ? m.importance : 'medium';
  const topic = safe(clip(m.topic || 'general', 80)) || 'general';
  return serial(async () => {
    const page = await loadOrCreate(personName);
    const book = parseNotebook(page.markdown, personName);
    const entry = { ts: new Date().toISOString(), kind, topic, importance, summary };
    const hit = book.memories.find((x) => x.summary.toLowerCase() === summary.toLowerCase());
    if (hit) Object.assign(hit, entry); else book.memories.push(entry);
    book.memories = book.memories.slice(-80);
    const markdown = renderNotebook(personName, book.memories, book.turns);
    const saved = await savePage({ ...page, title: `Nexus Memory: ${personName}`, markdown });
    const index = await loadIndex();
    await touchPerson(index, personName, saved);
    return { person: shape(personName, saved, parseNotebook(markdown, personName)), entry };
  });
}

const stems = (s) => new Set((String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter((w) => !STOP_WORD.has(w)));
function overlaps(text, q) { const m = stems(text); for (const w of q) if (m.has(w)) return true; return false; }
export function selectRecall(person, query, { explicit = false, limit = 6 } = {}) {
  if (!person) return [];
  const memories = person.memories || [];
  const turns = person.turns || [];
  const asMem = (m) => ({ topic: m.topic, summary: m.summary, kind: m.kind, importance: m.importance, ts: m.ts });
  if (explicit) {
    const mem = memories.slice(-limit).map(asMem);
    if (mem.length) return mem;
    return turns.slice(-3).map((t) => ({ topic: 'conversation', summary: t.summary, ts: t.ts }));
  }
  const q = stems(query);
  if (!q.size) return [];
  const hits = memories.filter((m) => overlaps(`${m.topic} ${m.summary}`, q));
  if (hits.length) return hits.slice(-limit).map(asMem);
  return turns.filter((t) => overlaps(t.summary, q)).slice(-3).map((t) => ({ topic: 'conversation', summary: t.summary, ts: t.ts }));
}
export async function recallNotebook(name, query, opts = {}) {
  try {
    const person = await getPerson(name);
    return selectRecall(person, query, opts);
  } catch { return []; }
}

export async function resolveIdentity(user, text) {
  const detected = detectIdentity(text);
  if (detected?.name) return { name: detected.name, explicit: true };
  if (!user || !canStore()) return null;
  try {
    const index = await loadIndex();
    const hit = [...(index.sessions || [])].reverse().find((s) => s.user === user);
    return hit?.name ? { name: canonicalName(hit.name), explicit: false } : null;
  } catch { return null; }
}
export async function rememberSession(user, name) {
  const personName = canonicalName(name);
  if (!personName || !user || !canStore()) return null;
  return serial(async () => {
    const index = await loadIndex();
    index.sessions = (index.sessions || []).filter((s) => s.user !== user);
    index.sessions.push({ user: String(user).slice(0, 64), name: personName, at: new Date().toISOString() });
    index.sessions = index.sessions.slice(-300);
    await saveIndex(index);
    return { user, name: personName };
  });
}

export function summarizeTurn(userText, assistantText) {
  const u = safe(clip(userText, 160));
  const a = safe(clip(assistantText, 160));
  if (!u && !a) return '';
  return `User: ${u} Nexus: ${a}`.trim();
}
function factFromMessage(text) {
  const stripped = String(text || '').replace(/\s+/g, ' ').trim()
    .replace(/^(?:remember me,?\s+)?(?:it'?s|it is|i'?m|i am|my name is|this is)\s+[A-Za-z][A-Za-z'-]{1,39}\b[,.]?\s*/i, '')
    .trim();
  if (stripped.length < 12) return '';
  return safe(clip(stripped, 600));
}
export async function appendExchange(name, { user, assistant, source } = {}) {
  const personName = canonicalName(name);
  if (!personName) return null;
  if (!canStore()) throw Object.assign(new Error('WPCOM_TOKEN is not configured'), { status: 503 });
  const summary = summarizeTurn(user, assistant);
  if (!summary || SECRET_RE.test(`${summary} ${user || ''}`)) return null;
  return serial(async () => {
    const page = await loadOrCreate(personName);
    const book = parseNotebook(page.markdown, personName);
    book.turns.push({ ts: new Date().toISOString(), summary: summary + (source ? ` (${safe(source).slice(0, 40)})` : '') });
    const fact = factFromMessage(user);
    if (fact && !SECRET_RE.test(fact) && !book.memories.some((m) => m.summary.toLowerCase() === fact.toLowerCase())) {
      book.memories.push({ ts: new Date().toISOString(), kind: 'memory', topic: 'conversation', importance: 'medium', summary: fact });
    }
    book.turns = book.turns.slice(-40);
    book.memories = book.memories.slice(-80);
    const markdown = renderNotebook(personName, book.memories, book.turns);
    const saved = await savePage({ ...page, title: `Nexus Memory: ${personName}`, markdown });
    const index = await loadIndex();
    await touchPerson(index, personName, saved);
    return shape(personName, saved, parseNotebook(markdown, personName));
  });
}
