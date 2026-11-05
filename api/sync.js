// /api/sync — Nexus <-> NexusApp (Android) sync. Auth: NEXUS_API_KEY in x-nexus-key, Authorization: Bearer, or ?key=.
//   GET  /api/sync?user=<id>&since=<ISO>                -> {ok, now, memories[], skills[]}
//   POST /api/sync {user, source:"android", since?, memories:[...], skills:[...]} -> {ok, now, pushed, pull:{memories, skills}}
export const config = { maxDuration: 60 };
import { apiKeyOk, validUser, normalizeUser, body, fail } from './_lib/http.js';
import { pull, push, validSource } from './_lib/sync.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-nexus-key, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!apiKeyOk(req)) return res.status(401).json({ ok: false, error: 'NEXUS_API_KEY required (x-nexus-key header, Bearer token or ?key=)' });
  try {
    const now = new Date().toISOString();
    if (req.method === 'GET') {
      const { since } = req.query || {};
      const user = normalizeUser(req.query?.user);
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'user must be 3-64 chars [a-z0-9-]' });
      if (since && isNaN(Date.parse(since))) return res.status(400).json({ ok: false, error: 'since must be an ISO date' });
      return res.status(200).json({ ok: true, now, ...(await pull(user, since)) });
    }
    if (req.method === 'POST') {
      const b = body(req); const source = String(b.source || 'android').toLowerCase();
      const user = normalizeUser(b.user);
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'user must be 3-64 chars [a-z0-9-]' });
      if (!validSource(source)) return res.status(400).json({ ok: false, error: 'bad source' });
      if (b.since && isNaN(Date.parse(b.since))) return res.status(400).json({ ok: false, error: 'since must be an ISO date' });
      if (!Array.isArray(b.memories || []) || !Array.isArray(b.skills || [])) return res.status(400).json({ ok: false, error: 'memories and skills must be arrays' });
      const pushed = await push(user, source, { memories: b.memories || [], skills: b.skills || [] });
      const data = await pull(user, b.since);
      return res.status(200).json({ ok: true, now: new Date().toISOString(), source, pushed, pull: data }); // use `now` as the next since
    }
    return res.status(405).json({ ok: false, error: 'use GET or POST' });
  } catch (e) { return fail(res, e); }
}
