// /api/memory — Hippocampus API. Memories live in the private Vercel Blob store (nexus/rec/memory/<user>.json).
//   GET  /api/memory?action=list&user=<id>[&kind=][&q=][&limit=20]
//   GET  /api/memory?action=read&id=<memId>&user=<id>
//   POST /api/memory?action=write  {user, kind, topic, summary, details, importance, tags[], next_actions[], source}
// No delete over the API. User ids are random per-browser ids (unguessable); NEXUS_LOCK_KEY can additionally lock it.
export const config = { maxDuration: 30 };
import { listRecords, getRecord } from './_lib/store.js';
import { writeMemory, effectiveStrength, loadMemories } from './_lib/memory.js';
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
      const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
      let items;
      try { items = await listRecords('memory', { user, kind, limit, search: q }); }
      catch (e) {
        // Blob store unavailable — fall back to the durable WordPress memory page
        items = await loadMemories(user, 200).catch(() => []);
      }
      if (kind) items = items.filter((m) => m.kind === kind);
      if (q) { const needle = String(q).toLowerCase(); items = items.filter((m) => `${m.topic} ${m.summary} ${(m.tags || []).join(' ')}`.toLowerCase().includes(needle)); }
      return res.status(200).json({ ok: true, items: items.slice(-limit).reverse().map(view) });
    }
    if (action === 'read' && req.method === 'GET') {
      const { id } = req.query;
      const user = normalizeUser(req.query.user);
      if (!id || !validUser(user)) return res.status(400).json({ ok: false, error: 'id and user required' });
      const item = await getRecord(String(id), 'memory', user);
      if (!item) return res.status(404).json({ ok: false, error: 'not found' });
      return res.status(200).json({ ok: true, item: view(item) });
    }
    if (action === 'write' && req.method === 'POST') {
      const b = body(req);
      const user = normalizeUser(b.user);
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'bad user' });
      if (String(b.summary || b.text || '').length > 4000) return res.status(400).json({ ok: false, error: 'summary too long' });
      const item = await writeMemory(user, b);
      return res.status(item.deduped ? 200 : 201).json({ ok: true, item });
    }
    if (req.method === 'DELETE' || action === 'delete') return res.status(405).json({ ok: false, error: 'delete not supported' });
    return res.status(400).json({ ok: false, error: 'use action=list|read (GET) or write (POST)' });
  } catch (e) { return fail(res, e); }
}
