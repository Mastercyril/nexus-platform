// /api/memory — Hippocampus API. Memories live in the private Vercel Blob store (nexus/rec/memory/<user>.json).
//   GET  /api/memory?action=list&user=<id>[&kind=][&q=][&limit=20]
//   GET  /api/memory?action=read&id=<memId>&user=<id>
//   POST /api/memory?action=write  {user, kind, topic, summary, details, importance, tags[], next_actions[], source}
//   GET  /api/memory?action=notebook&user=<id>   learned context for the next session
//   POST /api/memory?action=learn  {user, source, turn:{user, assistant}}
// No delete over the API. User ids are random per-browser ids (unguessable); NEXUS_LOCK_KEY can additionally lock it.
export const config = { maxDuration: 60 };
import { listRecords, getRecord } from './_lib/store.js';
import { writeMemory, effectiveStrength } from './_lib/memory.js';
import { learnTurn, loadNotebook } from './_lib/notebook.js';
import { KINDS } from './_lib/feeds.js';
import { guard, validUser, normalizeUser, body, fail } from './_lib/http.js';

const view = (m) => ({ ...m, effective_strength: +effectiveStrength(m).toFixed(4) });
export default async function handler(req, res) {
  if (guard(req, res)) return;
  const action = req.query?.action;
  try {
    if (action === 'list' && req.method === 'GET') {
      const { kind, q } = req.query;
      const user = normalizeUser(req.query.user);
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'user must be 3-64 chars [a-z0-9-]' });
      if (kind && !KINDS.includes(kind)) return res.status(400).json({ ok: false, error: 'bad kind' });
      const limit = Math.min(8000, Math.max(1, parseInt(req.query.limit, 10) || 20));
      return res.status(200).json({ ok: true, items: (await listRecords('memory', { user, kind, limit, search: q })).map(view) });
    }
    if (action === 'read' && req.method === 'GET') {
      const { id } = req.query;
      const user = normalizeUser(req.query.user);
      if (!id || !validUser(user)) return res.status(400).json({ ok: false, error: 'id and user required' });
      const item = await getRecord(String(id), 'memory', user);
      if (!item) return res.status(404).json({ ok: false, error: 'not found' });
      return res.status(200).json({ ok: true, item: view(item) });
    }
    if (action === 'notebook' && req.method === 'GET') {
      const user = normalizeUser(req.query.user);
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'bad user' });
      const book = await loadNotebook(user);
      return res.status(200).json({ ok: true, system: book.system, pages: book.pages, wordpress: book.wordpress, count: book.notes.length, reflections: book.reflections.length, notes: book.notes.map(view) });
    }
    if (action === 'learn' && req.method === 'POST') {
      const b = body(req);
      const user = normalizeUser(b.user);
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'bad user' });
      const out = await learnTurn(user, b.turn || {}, { source: String(b.source || 'own-q').slice(0, 40) });
      return res.status(200).json({ ok: true, skipped: out.skipped, via: out.via, extract_error: out.extract_error, wordpress: out.wordpress, notes: (out.notes || []).map(view) });
    }
    if (action === 'write' && req.method === 'POST') {
      const b = body(req);
      const user = normalizeUser(b.user);
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'bad user' });
      if (String(b.summary || b.text || '').length > 100000) return res.status(400).json({ ok: false, error: 'summary too long' });
      const item = await writeMemory(user, b);
      return res.status(item.deduped ? 200 : 201).json({ ok: true, item });
    }
    if (req.method === 'DELETE' || action === 'delete') return res.status(405).json({ ok: false, error: 'delete not supported' });
    return res.status(400).json({ ok: false, error: 'use action=list|read|notebook (GET) or write|learn (POST)' });
  } catch (e) { return fail(res, e); }
}
