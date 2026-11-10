// /api/memory — Hippocampus API.
// Per-person markdown notebooks on WordPress are the primary store (action=status|person|people|write with person).
// The original per-user Blob records stay available (action=list|read|write with user). Blob 403 is non-fatal;
// those reads fall back to the WordPress JSON page when it is configured.
//   GET  /api/memory?action=status
//   GET  /api/memory?action=person&person=<Name>
//   GET  /api/memory?action=people          (owner key: x-nexus-key / Bearer NEXUS_API_KEY)
//   GET  /api/memory?action=list&user=<id>[&kind=][&q=][&limit=20]
//   GET  /api/memory?action=read&id=<memId>&user=<id>
//   POST /api/memory?action=write  {person, summary, kind, topic, importance}  or  {user, kind, topic, summary, ...}
// No delete over the API. User ids are random per-browser ids (unguessable); NEXUS_LOCK_KEY can additionally lock it.
export const config = { maxDuration: 30 };
import { listRecords, getRecord, blobHealth } from './_lib/store.js';
import { writeMemory, effectiveStrength, loadMemories } from './_lib/memory.js';
import { notebookStatus, getPerson, listPeople, writePersonMemory, canonicalName, MEMORY_PROTOCOL } from './_lib/notebook.js';
import { KINDS } from './_lib/feeds.js';
import { guard, validUser, normalizeUser, body, fail, apiKeyOk } from './_lib/http.js';

const view = (m) => ({ ...m, effective_strength: +effectiveStrength(m).toFixed(4) });
export default async function handler(req, res) {
  if (guard(req, res)) return;
  const action = req.query?.action;
  try {
    if (action === 'status' && req.method === 'GET') {
      const [{ wordpress }, blob] = await Promise.all([notebookStatus(), blobHealth()]);
      const active = wordpress.reachable ? 'wordpress' : (blob.healthy ? 'blob' : 'none');
      return res.status(200).json({ ok: !!wordpress.reachable, memory_protocol: MEMORY_PROTOCOL, backend: active, active, wordpress, blob });
    }
    if (action === 'people' && req.method === 'GET') {
      if (!apiKeyOk(req)) return res.status(401).json({ ok: false, error: 'owner key required' });
      const people = await listPeople();
      return res.status(200).json({ ok: true, memory_protocol: MEMORY_PROTOCOL, people });
    }
    if (action === 'person' && req.method === 'GET') {
      const name = canonicalName(req.query.person || req.query.name);
      if (!name) return res.status(400).json({ ok: false, error: 'name required' });
      const person = await getPerson(name);
      if (!person) return res.status(404).json({ ok: false, error: 'notebook not found' });
      return res.status(200).json({ ok: true, memory_protocol: MEMORY_PROTOCOL, person });
    }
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
      let item;
      try { item = await getRecord(String(id), 'memory', user); }
      catch (e) { if (!e.blobDenied) throw e; item = null; }
      if (!item) return res.status(404).json({ ok: false, error: 'not found' });
      return res.status(200).json({ ok: true, item: view(item) });
    }
    if (action === 'write' && req.method === 'POST') {
      const b = body(req);
      if (String(b.summary || b.text || '').length > 4000) return res.status(400).json({ ok: false, error: 'summary too long' });
      const personName = canonicalName(b.person || b.name);
      if (personName) {
        const saved = await writePersonMemory(personName, b);
        let item = { ...saved.entry, person: personName };
        const user = normalizeUser(b.user);
        if (validUser(user)) {
          try { item = await writeMemory(user, b); } catch (e) { if (!e.blobDenied && e.status !== 503) throw e; }
        }
        return res.status(201).json({ ok: true, memory_protocol: MEMORY_PROTOCOL, person: saved.person, item });
      }
      const user = normalizeUser(b.user);
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'bad user' });
      const item = await writeMemory(user, b);
      return res.status(item.deduped ? 200 : 201).json({ ok: true, item });
    }
    if (req.method === 'DELETE' || action === 'delete') return res.status(405).json({ ok: false, error: 'delete not supported' });
    return res.status(400).json({ ok: false, error: 'use action=status|person|people|list|read (GET) or write (POST)' });
  } catch (e) { return fail(res, e); }
}
