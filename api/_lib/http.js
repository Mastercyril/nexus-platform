import crypto from 'node:crypto';
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const ha = crypto.createHash('sha256').update(a).digest(), hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
// Returns true if the request was fully handled (preflight / rejected).
export function isAdmin(req) {
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const key = req.headers['x-nexus-key'] || '';
  return !!((process.env.NEXUS_ADMIN_KEY && safeEqual(key, process.env.NEXUS_ADMIN_KEY)) || (process.env.CRON_SECRET && safeEqual(bearer, process.env.CRON_SECRET)));
}
const MEMORY_ORIGINS = ['https://13thchamber-memory.puter.site', 'https://13thchamberinc.wordpress.com'];
export function guard(req, res, { methods = 'GET, POST, OPTIONS', admin = false } = {}) {
  const allowed = [...MEMORY_ORIGINS, ...(process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)];
  const origin = req.headers.origin;
  if (origin && (allowed.includes('*') || allowed.includes(origin))) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-nexus-key, Authorization');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const key = req.headers['x-nexus-key'] || '';
  if (admin) {
    if (!isAdmin(req)) { res.status(401).json({ ok: false, error: 'admin key required' }); return true; }
    return false;
  }
  // optional site-wide lock (unset by default so the public web app keeps working). NEXUS_API_KEY is scoped to
  // /api/sync, /api/mcp and android chat (see apiKeyOk) and does NOT lock the web endpoints.
  if (process.env.NEXUS_LOCK_KEY && !safeEqual(key, process.env.NEXUS_LOCK_KEY) && !(process.env.NEXUS_ADMIN_KEY && safeEqual(key, process.env.NEXUS_ADMIN_KEY))) {
    res.status(401).json({ ok: false, error: 'unauthorized' }); return true;
  }
  return false;
}
export const validUser = (u) => typeof u === 'string' && /^[a-z0-9-]{3,64}$/.test(u);
// Android sends ids like user_lead_joseph and user_<uuid>. Fold them into the storage id.
// An id that already matches validUser is returned unchanged.
export function normalizeUser(id) {
  if (typeof id !== 'string') return '';
  if (validUser(id)) return id;
  return id.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}
export function body(req) { return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); }
export function fail(res, e) {
  if (e instanceof SyntaxError) return res.status(400).json({ ok: false, error: 'invalid JSON body' });
  const status = e.status || (e.wpStatus === 503 ? 503 : e.wpStatus === 404 ? 404 : 500);
  return res.status(status).json({ ok: false, error: e.message });
}
// scoped client key (Android app / MCP clients): x-nexus-key header, Authorization: Bearer, or ?key= (URL-only clients)
export function presentedKey(req) {
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return String(req.headers['x-nexus-key'] || bearer || req.query?.key || '');
}
export function apiKeyOk(req) {
  const k = presentedKey(req);
  return !!((process.env.NEXUS_API_KEY && safeEqual(k, process.env.NEXUS_API_KEY)) || (process.env.NEXUS_ADMIN_KEY && safeEqual(k, process.env.NEXUS_ADMIN_KEY)));
}
