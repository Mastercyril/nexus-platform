// Nexus · storage diagnostics. Owner key only.
import { listBuckets, listObjects, r2Configured } from './_lib/r2.js';
import { sha256 } from './_lib/store.js';

const OWNER_HASH = process.env.MEMORY_BANK_HASH || '37c78c4bedbb92ea19c7405a8bea8b8adee1006f5a1d9c128d0ef7f606057c88';
export default async function handler(req, res) {
  const key = String(req.query?.key || '');
  const owner = (process.env.MEMORY_BANK_KEY && key === process.env.MEMORY_BANK_KEY) || (key && sha256(key) === OWNER_HASH);
  if (!owner) return res.status(403).json({ error: 'not allowed' });
  const op = String(req.query?.op || 'status');
  try {
    if (op === 'buckets') return res.status(200).json({ ok: true, buckets: await listBuckets() });
    if (op === 'objects') return res.status(200).json({ ok: true, keys: await listObjects(String(req.query?.prefix || ''), Math.min(100, +req.query?.limit || 20)) });
    return res.status(200).json({ ok: true, configured: await r2Configured() });
  } catch (e) {
    return res.status(502).json({ ok: false, error: String((e && e.message) || e).slice(0, 220) });
  }
}
