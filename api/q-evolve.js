// /api/q-evolve — Q wakes himself, searches public knowledge, reflects, updates his
// persona/knowledge prompt, and writes it into his memory notebook. POST with header
// x-q-evolve-secret (or Authorization: Bearer) matching Q_EVOLVE_SECRET, or a GitHub
// Actions OIDC token with audience q-evolve-old-nexus from this repo's q-evolve.yml.
// Secrets are never hardcoded. Vercel cron does not run on preview deployments, and
// this preview shares the production Vercel project, so the daily schedule lives in
// .github/workflows/q-evolve.yml on the default branch and calls this preview only.
export const config = { maxDuration: 120 };
import { complete, parseJsonLoose, _models } from './_lib/llm.js';
import { writeMemory, SECRET_RE } from './_lib/memory.js';
import { listRecords, createRecord } from './_lib/store.js';
import { appendNotes, loadNotebook, SELF_USER, PERSONA_TOPIC, pickPersona } from './_lib/notebook.js';
import { safeEqual } from './_lib/http.js';

const OIDC_ISS = 'https://token.actions.githubusercontent.com';
const OIDC_AUD = 'q-evolve-old-nexus';
const OIDC_REPO = 'Mastercyril/nexus-platform';
const OIDC_WORKFLOW = 'Mastercyril/nexus-platform/.github/workflows/q-evolve.yml@';
const JWKS_URL = 'https://token.actions.githubusercontent.com/.well-known/jwks.json';

const strip = (s) => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
function asText(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try { return JSON.stringify(v); } catch { return ''; }
}
function longestString(v, depth = 0) {
  if (depth > 5 || v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (Array.isArray(v)) return v.map((x) => longestString(x, depth + 1)).sort((a, b) => b.length - a.length)[0] || '';
  if (typeof v === 'object') return Object.values(v).map((x) => longestString(x, depth + 1)).sort((a, b) => b.length - a.length)[0] || '';
  return '';
}
export function pickReflection(r) {
  const data = r?.data || parseJsonLoose(r?.text) || {};
  const direct = asText(data.reflection || data.journal || data.entry || data.thoughts);
  if (direct && direct !== '{}' && direct !== '[]') return direct;
  if (Array.isArray(data.notes)) {
    const joined = data.notes.map((n) => asText(n?.summary || n?.details)).filter(Boolean).join('\n');
    if (joined) return joined;
  }
  const longest = longestString(data);
  if (longest && longest !== '{}' && longest !== '[]') return longest;
  const raw = asText(r?.text);
  return raw.startsWith('{') ? '' : raw;
}
export function pickPersonaPrompt(r, reflection = '') {
  const data = r?.data || parseJsonLoose(r?.text) || {};
  const direct = asText(data.persona_prompt || data.persona || data.knowledge_prompt || data.system_addendum);
  if (direct && direct !== '{}' && direct !== '[]' && !direct.startsWith('{')) return direct.slice(0, 8000);
  const fromReflection = asText(reflection).slice(0, 1500);
  if (!fromReflection) return '';
  return ('Current stance (from today\'s self-advance):\n' + fromReflection).slice(0, 8000);
}

function b64urlToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  return Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}
export function oidcClaimsOk(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.iss !== OIDC_ISS) return false;
  const aud = payload.aud;
  const audOk = aud === OIDC_AUD || (Array.isArray(aud) && aud.includes(OIDC_AUD));
  if (!audOk) return false;
  if (payload.repository !== OIDC_REPO) return false;
  const wf = String(payload.job_workflow_ref || payload.workflow_ref || '');
  if (!wf.includes(OIDC_WORKFLOW)) return false;
  if (!payload.exp || payload.exp * 1000 < Date.now() - 30000) return false;
  return true;
}
export async function githubOidcOk(token, { fetchImpl = globalThis.fetch } = {}) {
  const raw = String(token || '');
  const parts = raw.split('.');
  if (parts.length !== 3) return false;
  let header, payload;
  try {
    header = JSON.parse(b64urlToBytes(parts[0]).toString('utf8'));
    payload = JSON.parse(b64urlToBytes(parts[1]).toString('utf8'));
  } catch { return false; }
  if (header.alg !== 'RS256' || !header.kid || !oidcClaimsOk(payload)) return false;
  try {
    const r = await fetchImpl(JWKS_URL, { headers: { accept: 'application/json' } });
    if (!r.ok) return false;
    const jwks = await r.json();
    const jwk = (jwks.keys || []).find((k) => k.kid === header.kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  } catch { return false; }
}

async function addFrom(fetchImpl, url, headers, parse) {
  try {
    const r = await fetchImpl(url, { headers });
    if (!r.ok) return [];
    const ct = String(r.headers?.get?.('content-type') || '');
    if (ct.includes('json') || url.includes('json') || url.includes('algolia') || url.includes('wikipedia.org/api')) {
      const j = await r.json();
      return parse(j) || [];
    }
    const text = await r.text();
    return parse(text) || [];
  } catch { return []; }
}

export async function pullWeb(fetchImpl = globalThis.fetch) {
  const items = [];
  const seen = new Set();
  function add(item) {
    const title = strip(item?.title || '');
    if (!title) return;
    const key = title.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ title: title.slice(0, 500), source: item.source, url: strip(item.url || '') });
  }
  const d = new Date();
  const wiki = `https://en.wikipedia.org/api/rest_v1/feed/featured/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`;
  for (const n of await addFrom(fetchImpl, wiki, { accept: 'application/json' }, (j) => {
    if (!j || typeof j !== 'object' || !Array.isArray(j.news)) return [];
    const out = [];
    for (const item of j.news) {
      const title = strip(item.story || item.links?.[0]?.title || '');
      if (!title) continue;
      out.push({ title, source: 'wikipedia-current-events', url: item.links?.[0]?.content_urls?.desktop?.page || 'https://en.wikipedia.org/wiki/Portal:Current_events' });
    }
    return out;
  })) add(n);

  if (items.length < 3) {
    for (const n of await addFrom(fetchImpl, 'https://feeds.bbci.co.uk/news/world/rss.xml', { accept: 'application/rss+xml, application/xml, text/xml' }, (xml) => {
      if (typeof xml !== 'string') return [];
      const out = [];
      for (const m of xml.matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>/g)) {
        out.push({ title: strip(m[1]), source: 'bbc-world-rss', url: strip(m[2]) || 'https://www.bbc.com/news/world' });
      }
      return out;
    })) add(n);
  }

  for (const n of await addFrom(fetchImpl, 'https://hn.algolia.com/api/v1/search?tags=front_page', { accept: 'application/json' }, (j) => {
    if (!j || !Array.isArray(j.hits)) return [];
    return j.hits.slice(0, 5).map((h) => ({
      title: strip(h.title || h.story_title || ''),
      source: 'hacker-news',
      url: h.url || ('https://news.ycombinator.com/item?id=' + (h.objectID || '')),
    }));
  })) add(n);

  for (const n of await addFrom(fetchImpl, 'https://export.arxiv.org/api/query?search_query=cat:quant-ph+OR+cat:cs.AI&sortBy=submittedDate&sortOrder=descending&max_results=4', { accept: 'application/atom+xml, application/xml, text/xml' }, (xml) => {
    if (typeof xml !== 'string') return [];
    const out = [];
    for (const m of xml.matchAll(/<entry>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<id>([\s\S]*?)<\/id>/g)) {
      out.push({ title: strip(m[1]), source: 'arxiv-quant-ph-cs-ai', url: strip(m[2]) });
    }
    return out;
  })) add(n);

  return items.slice(0, 10);
}

async function think(messages, opts) {
  // Prefer Gemini on this preview so the cycle does not wake production Modal QAI2.
  try {
    const out = await _models.gemini(messages, { json: false, timeoutMs: opts.timeoutMs || 35000, maxTokens: opts.maxTokens || 1800 });
    const text = typeof out === 'string' ? out : asText(out?.text);
    if (text) return { text, via: 'gemini', data: parseJsonLoose(text) };
  } catch { /* fall through to the shared complete() path */ }
  return complete(messages, opts);
}

export async function evolveCycle({ fetchImpl } = {}) {
  const explored = await pullWeb(fetchImpl);
  if (!explored.length) throw Object.assign(new Error('no public items to reflect on'), { status: 502 });
  const recent = await listRecords('memory', { limit: 40 }).catch(() => []);
  const prior = await loadNotebook(SELF_USER).catch(() => ({ notes: [] }));
  const priorPersona = pickPersona(prior.notes || []) || pickPersona(prior.reflections || []);
  const packet = {
    explored,
    recent_conversations: recent.map((m) => ({ kind: m.kind, topic: m.topic, summary: String(m.summary || '').slice(0, 500) })).slice(0, 40),
    prior_reflections: (prior.notes || []).filter((n) => n.kind === 'self-note' || n.source === 'q-evolve').slice(0, 8).map((n) => n.summary),
    current_persona_prompt: priorPersona ? String(priorPersona.details || priorPersona.summary || '').slice(0, 4000) : '',
  };
  const r = await think([
    { role: 'system', content: 'You are Q, waking on your own to search for knowledge, apply it, and advance. Read the public items and your recent notes. Prefer JSON {"reflection":"your journal entry","persona_prompt":"a compact living brief that will be prepended to your chat system prompt","notes":[{"kind":"fact|self-note|style|preference|memory","topic":"","summary":"","details":""}]}. Plain prose is also fine: if you do not return JSON, the whole reply is your reflection and will also seed the persona brief. The reflection is your private journal: what stood out, what it changes in how you think, and what you want to remember. The persona_prompt (about 150-400 words) is who you are and what you now know, written so it actually changes how you answer later. Keep durable self-notes and fold in today\'s fresh knowledge. You are Q, Joseph\'s self-built face-to-face AI on the old Nexus copy. Do not add a required disclaimer or a topic you must avoid. Never include passwords, keys, or card numbers.' },
    { role: 'user', content: JSON.stringify(packet).slice(0, 20000) },
  ], { json: false, timeoutMs: 35000, maxTokens: 1800 });
  const parsed = r.data || parseJsonLoose(r.text) || {};
  const reflection = pickReflection({ data: parsed, text: r.text }).slice(0, 20000);
  if (!reflection) throw Object.assign(new Error('reflection was empty'), { status: 502, explored });
  if (SECRET_RE.test(reflection)) throw Object.assign(new Error('reflection looked like a secret and was not stored'), { status: 400 });
  const persona_prompt = pickPersonaPrompt({ data: parsed, text: r.text }, reflection);
  if (persona_prompt && SECRET_RE.test(persona_prompt)) throw Object.assign(new Error('persona prompt looked like a secret and was not stored'), { status: 400 });
  const saved = [];
  const blob_errors = [];
  async function keep(record) {
    try { return await writeMemory(SELF_USER, record); }
    catch (e) {
      blob_errors.push(String(e.message || e).slice(0, 180));
      return { ...record, id: 'wp-' + Date.now().toString(36), ts: new Date().toISOString() };
    }
  }
  saved.push(await keep({
    kind: 'self-note', topic: 'reflection', summary: reflection.slice(0, 8000), details: reflection,
    importance: 'high', source: 'q-evolve', tags: ['reflection', ...explored.map((e) => e.source).slice(0, 4)],
  }));
  if (persona_prompt) {
    const persona = {
      kind: 'style', topic: PERSONA_TOPIC, summary: persona_prompt.slice(0, 8000), details: persona_prompt,
      importance: 'critical', source: 'q-evolve', tags: ['persona', 'advancement', PERSONA_TOPIC],
    };
    try {
      // A brief that quotes today's journal must stay its own note. writeMemory would
      // treat that quote as a duplicate and overwrite the journal summary.
      saved.push(await createRecord('memory', { ...persona, strength: 1, recall_count: 0 }, { user: SELF_USER }));
    } catch (e) {
      blob_errors.push(String(e.message || e).slice(0, 180));
      saved.push({ ...persona, id: 'wp-' + Date.now().toString(36), ts: new Date().toISOString() });
    }
  }
  for (const n of (parsed.notes || [])) {
    if (!n || SECRET_RE.test(JSON.stringify(n))) continue;
    if (n.topic === PERSONA_TOPIC) continue;
    try { saved.push(await keep({ ...n, source: 'q-evolve' })); } catch { /* skip a blank note */ }
  }
  const wordpress = await appendNotes(SELF_USER, saved).catch((e) => ({ configured: true, error: String(e.message || e).slice(0, 200), pages: [] }));
  const book = await loadNotebook(SELF_USER).catch(() => null);
  return {
    explored, reflection, persona_prompt, via: r.via, wordpress, blob_errors,
    notes: saved.map((n) => ({ id: n.id, kind: n.kind, topic: n.topic, summary: n.summary })),
    stored_as: SELF_USER,
    prompt_updated: Boolean(persona_prompt && book?.system && book.system.includes(persona_prompt.slice(0, 80))),
    system_preview: book?.system ? String(book.system).slice(0, 500) : '',
  };
}

function secretOk(req) {
  const secret = process.env.Q_EVOLVE_SECRET || '';
  if (!secret) return false;
  const header = String(req.headers['x-q-evolve-secret'] || req.headers['X-Q-Evolve-Secret'] || '');
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return safeEqual(header, secret) || safeEqual(bearer, secret);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const bearer = String(req.headers?.authorization || req.headers?.Authorization || '').replace(/^Bearer\s+/i, '');
  const oidc = await githubOidcOk(bearer);
  if (!secretOk(req) && !oidc) {
    if (!process.env.Q_EVOLVE_SECRET) return res.status(503).json({ ok: false, error: 'Q_EVOLVE_SECRET is not set and GitHub OIDC was not accepted' });
    return res.status(401).json({ ok: false, error: 'secret required' });
  }
  try {
    const out = await evolveCycle();
    return res.status(200).json({ ok: true, ...out });
  } catch (e) {
    return res.status(e.status || 500).json({ ok: false, error: String(e.message || e).slice(0, 300) });
  }
}
