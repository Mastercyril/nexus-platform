// Nexus Foundation AI — server-side brain.
// Vercel serverless function: proxies chat to the Vercel AI Gateway so the
// AI Gateway key never touches the browser. WordPress data-center pages and
// the Nexus hub all call this one endpoint. (Nexus v2 uses it as the backup model when QAI2 is offline.)
import { CAPS, cutDegenerate } from './_lib/antiloop.js';
import { apiKeyOk, validUser, normalizeUser } from './_lib/http.js';
// source:"android" (NexusApp): the full Nexus pipeline (Modal QAI2, then Gemini, memory recall + writeback, loop guard,
// learning) instead of the plain gateway proxy. Needs NEXUS_API_KEY (x-nexus-key / Bearer). Body: {source, user, messages}.
const GATEWAY = 'https://ai-gateway.vercel.sh/v1/chat/completions';
const ALLOWED_ORIGINS = [
  'https://nexusxo-josephdougherty483-7465s-projects.vercel.app',
  'https://quantumnexus-josephdougherty483-7465s-projects.vercel.app',
  'https://13thchamber.wordpress.com',
  'https://13thchamber.wpcomstaging.com',
  'https://13thchamberllc.com',
  'https://13thchamberinc.com',
  'https://quantumqsam.com',
  'https://13thchamberinc.wordpress.com',
  ...(process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
];

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-nexus-key, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });

  const src = String(req.body?.source || '').toLowerCase();
  if (src === 'android') {
    if (!apiKeyOk(req)) return res.status(401).json({ error: 'NEXUS_API_KEY required for source android' });
    const messages = req.body?.messages;
    const user = normalizeUser(req.body?.user);
    if (!validUser(user) || !Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'user (3-64 chars [a-z0-9-]) and messages required' });
    try {
      const { chatTurn } = await import('./runner.js');
      const r = await chatTurn(user, messages, { source: 'android' });
      return res.status(200).json({ ...r, content: r.reply });
    } catch (e) { return res.status(e.status || 502).json({ error: String(e.message || e).slice(0, 300) }); }
  }

  const origin = req.headers.origin || '';
  const sameHost = origin && req.headers.host && origin === 'https://' + req.headers.host;
  if (origin && !sameHost && !ALLOWED_ORIGINS.includes(origin)) {
    return res.status(403).json({ error: 'origin not allowed' });
  }

  const { messages, model, temperature, max_tokens } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages required' });
  }

  const key = process.env.AI_GATEWAY_API_KEY;
  if (!key) return res.status(500).json({ error: 'gateway key not configured' });

  try {
    const r = await fetch(GATEWAY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: model || 'openai/gpt-4o-mini', messages, stream: false,
        temperature: Math.min(1.3, Math.max(0, +temperature || 0.7)), max_tokens: Math.min(CAPS.chat_max_tokens, +max_tokens || CAPS.chat_max_tokens),
        frequency_penalty: CAPS.frequency_penalty, presence_penalty: CAPS.presence_penalty }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json({ error: j.error?.message || 'gateway error' });
    const c = cutDegenerate(j.choices?.[0]?.message?.content || '');
    return res.status(200).json({ content: c.text, model: j.model, via: 'vercel-ai-gateway', ...(c.cut ? { cut: true } : {}) });
  } catch (e) {
    return res.status(502).json({ error: 'gateway unreachable: ' + e.message });
  }
}
