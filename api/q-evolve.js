// /api/q-evolve — Q wakes himself, reads a few public items, reflects, and writes the
// reflection into his memory notebook. POST with header x-q-evolve-secret (or
// Authorization: Bearer) matching the Q_EVOLVE_SECRET env var. The secret is never
// hardcoded. Vercel cron does not run on preview deployments, so the schedule lives
// in .github/workflows/q-evolve.yml.
export const config = { maxDuration: 120 };
import { complete, parseJsonLoose } from './_lib/llm.js';
import { writeMemory, SECRET_RE } from './_lib/memory.js';
import { listRecords } from './_lib/store.js';
import { appendNotes, loadNotebook, SELF_USER } from './_lib/notebook.js';
import { safeEqual } from './_lib/http.js';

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
function pickReflection(r) {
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

export async function pullWeb(fetchImpl = globalThis.fetch) {
  const items = [];
  const d = new Date();
  const url = `https://en.wikipedia.org/api/rest_v1/feed/featured/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`;
  try {
    const r = await fetchImpl(url, { headers: { accept: 'application/json' } });
    if (r.ok) {
      const j = await r.json();
      for (const n of (j.news || [])) {
        const title = strip(n.story || n.links?.[0]?.title || '');
        if (!title) continue;
        items.push({ title: title.slice(0, 500), source: 'wikipedia-current-events', url: n.links?.[0]?.content_urls?.desktop?.page || 'https://en.wikipedia.org/wiki/Portal:Current_events' });
        if (items.length >= 4) break;
      }
    }
  } catch { /* try the RSS fallback */ }
  if (items.length < 3) {
    try {
      const r = await fetchImpl('https://feeds.bbci.co.uk/news/world/rss.xml', { headers: { accept: 'application/rss+xml, application/xml, text/xml' } });
      const xml = r.ok ? await r.text() : '';
      for (const m of xml.matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>/g)) {
        const title = strip(m[1]);
        if (!title) continue;
        items.push({ title: title.slice(0, 500), source: 'bbc-world-rss', url: strip(m[2]) || 'https://www.bbc.com/news/world' });
        if (items.length >= 5) break;
      }
    } catch { /* public sources unreachable */ }
  }
  return items.slice(0, 5);
}

export async function evolveCycle({ fetchImpl } = {}) {
  const explored = await pullWeb(fetchImpl);
  if (!explored.length) throw Object.assign(new Error('no public items to reflect on'), { status: 502 });
  const recent = await listRecords('memory', { limit: 40 }).catch(() => []);
  const prior = await loadNotebook(SELF_USER).catch(() => ({ notes: [] }));
  const packet = {
    explored,
    recent_conversations: recent.map((m) => ({ kind: m.kind, topic: m.topic, summary: String(m.summary || '').slice(0, 500) })).slice(0, 40),
    prior_reflections: (prior.notes || []).filter((n) => n.kind === 'self-note' || n.source === 'q-evolve').slice(0, 8).map((n) => n.summary),
  };
  const r = await complete([
    { role: 'system', content: 'You are Q, waking on your own to look outward and reflect. Read the public items and your recent notes. Return JSON {"reflection":"your journal entry as a non-empty string","notes":[{"kind":"fact|self-note|style|preference|memory","topic":"","summary":"","details":""}]}. The reflection is your private journal: what stood out, what it changes in how you think, and what you want to remember. notes are the pieces to keep. The reflection string must be present and non-empty. Do not add a required disclaimer or a topic you must avoid. Never include passwords, keys, or card numbers.' },
    { role: 'user', content: JSON.stringify(packet).slice(0, 20000) },
  ], { json: true, timeoutMs: 35000, maxTokens: 1500 });
  const reflection = pickReflection(r).slice(0, 20000);
  if (!reflection) throw Object.assign(new Error('reflection was empty'), { status: 502, explored });
  if (SECRET_RE.test(reflection)) throw Object.assign(new Error('reflection looked like a secret and was not stored'), { status: 400 });
  const saved = [];
  saved.push(await writeMemory(SELF_USER, {
    kind: 'self-note', topic: 'reflection', summary: reflection.slice(0, 8000), details: reflection,
    importance: 'high', source: 'q-evolve', tags: ['reflection', ...explored.map((e) => e.source).slice(0, 4)],
  }));
  for (const n of (r.data?.notes || [])) {
    if (!n || SECRET_RE.test(JSON.stringify(n))) continue;
    try { saved.push(await writeMemory(SELF_USER, { ...n, source: 'q-evolve' })); } catch { /* skip a blank note */ }
  }
  const wordpress = await appendNotes(SELF_USER, saved).catch((e) => ({ configured: true, error: String(e.message || e).slice(0, 200), pages: [] }));
  return {
    explored, reflection, via: r.via, wordpress,
    notes: saved.map((n) => ({ id: n.id, kind: n.kind, topic: n.topic, summary: n.summary })),
    stored_as: SELF_USER,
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
  if (!process.env.Q_EVOLVE_SECRET) return res.status(503).json({ ok: false, error: 'Q_EVOLVE_SECRET is not set' });
  if (!secretOk(req)) return res.status(401).json({ ok: false, error: 'secret required' });
  try {
    const out = await evolveCycle();
    return res.status(200).json({ ok: true, ...out });
  } catch (e) {
    return res.status(e.status || 500).json({ ok: false, error: String(e.message || e).slice(0, 300) });
  }
}
