// Nexus · deep abilities. Server-side only: the browser never learns which model is
// behind it and no third-party account is involved. Text and reasoning ride the same
// Gemini key the QAI2 fallback already uses; image creation needs an image model.
import { generate, hasKey } from './_lib/gemini.js';

export const config = { maxDuration: 180 };

const SYS = 'You are Nexus Supreme, the 13th Chamber LLC reasoning engine. Be exact. Show working for maths and logic, state assumptions, and never invent figures, prices, dates or results. If something is unknown, say so plainly.';
const IMAGE_MODELS = () => (process.env.SUPREME_IMAGE_MODELS || 'gemini-3.5-flash-image,gemini-2.5-flash-image').split(',').map(s => s.trim()).filter(Boolean);

function json(res, status, body) {
  res.status(status).setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

async function makeImage(prompt) {
  const key = process.env.GEMINI_API_KEY;
  if (!/^[A-Za-z0-9._-]{20,}$/.test(key || '')) throw new Error('image engine is not configured');
  let last = 'no image model answered';
  for (const model of IMAGE_MODELS()) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { last = d?.error?.message || `HTTP ${r.status} for ${model}`; continue; }
      const parts = d?.candidates?.[0]?.content?.parts || [];
      const img = parts.find(p => p.inline_data || p.inlineData);
      const data = img && (img.inline_data || img.inlineData);
      if (data?.data) return `data:${data.mime_type || data.mimeType || 'image/png'};base64,${data.data}`;
      last = `${model} returned no image`;
    } catch (e) { last = e.message || String(e); }
  }
  throw new Error(last);
}

async function fetchImage(url) {
  const r = await fetch(url, { headers: { accept: 'image/*' } });
  const ct = r.headers.get('content-type') || '';
  if (r.ok && ct.startsWith('image/')) {
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 2000) return `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`;
    return null;
  }
  return { status: r.status, type: ct };
}

async function freeImage(prompt, budgetMs = 70000) {
  const t0 = Date.now();
  let last = 'image service did not answer';
  for (let attempt = 0; attempt < 3; attempt++) {
    const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(prompt.slice(0, 900)) +
      '?width=768&height=768&nologo=true&seed=' + Math.floor(Math.random() * 1e6);
    try {
      const out = await fetchImage(url);
      if (typeof out === 'string') return out;
      last = `image service HTTP ${out.status}`;
      if (out.status === 402 || out.status === 429 || out.status === 503) {
        const wait = Math.min(50000, Math.max(0, budgetMs - (Date.now() - t0)));
        if (wait < 5000) break;
        await new Promise((r) => setTimeout(r, wait));
        continue;
      }
      break;
    } catch (e) { last = String(e.message || e); }
  }
  throw new Error(last);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const mode = String(body?.mode || 'chat');
  const prompt = String(body?.prompt || '').slice(0, 12000);
  const images = Array.isArray(body?.images) ? body.images.slice(0, 4) : [];
  if (!prompt) return json(res, 400, { error: 'prompt required' });

  if (mode === 'image') {
    try { return json(res, 200, { image: await makeImage(prompt), engine: 'image' }); }
    catch (e) {
      try {
        const img = await freeImage(prompt);
        return json(res, 200, { image: img, engine: 'free', note: String(e.message || e).slice(0, 120) });
      } catch (e2) {
        return json(res, 503, { error: 'Image creation is busy right now. ' + String(e2.message || e2) });
      }
    }
  }

  if (!hasKey()) return json(res, 503, { error: 'deep abilities are not configured on this deployment' });
  const messages = [{ role: 'system', content: SYS }, { role: 'user', content: prompt, ...(images.length ? { images } : {}) }];
  try {
    const out = await generate(messages, { maxTokens: 2048, timeoutMs: 45000 });
    const text = (out && (out.text || out.content)) || '';
    if (!text) return json(res, 502, { error: 'no answer' });
    return json(res, 200, { text, engine: 'deep' });
  } catch (e) {
    return json(res, 502, { error: String(e.message || e) });
  }
}
