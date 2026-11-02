// Nexus → QAI2 proxy. Forwards chat to the QAI2 Ollama server on Modal and streams the
// NDJSON reply back. Same-origin for the browser (no CORS), no secrets in client JS.
export const config = { maxDuration: 300 };
import { CAPS, detectDegenerate, cutDegenerate } from './_lib/antiloop.js';
const BASE = (process.env.QAI2_BASE || 'https://mastercyril--qai-service-ollamamultiserver-serve.modal.run').replace(/\/$/, '');
const DEFAULT_MODEL = process.env.QAI2_MODEL || 'josephdougherty483/qai2';

export default async function handler(req, res) {
  if (req.method === 'GET') {
    // health probe: /api/qai2?probe=1
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000); const t0 = Date.now();
    try { const r = await fetch(BASE + '/api/tags', { signal: ac.signal, redirect: 'manual' });
      const body = r.status === 200 ? await r.json().catch(() => null) : null;
      return res.status(200).json({ ok: r.status === 200, status: r.status, ms: Date.now() - t0, models: body?.models?.map(m => m.name) || null });
    } catch (e) { return res.status(200).json({ ok: false, status: 0, ms: Date.now() - t0, error: e.name === 'AbortError' ? 'QAI2 did not answer within 8s (Modal cold start or server down)' : String(e.message || e) }); }
    finally { clearTimeout(t); }
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });
  const { messages, model, stream = true, temperature, max_tokens } = req.body || {};
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'messages required' });
  const msgs = messages.slice(-24).map(m => ({ role: m.role, content: String(m.content || '').slice(0, 60000), ...(m.images ? { images: m.images } : {}) }));
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 285000);
  req.on('close', () => { if (!res.writableEnded) ac.abort(); });
  let r;
  try {
    r = await fetch(BASE + '/api/chat', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: model || DEFAULT_MODEL, stream: !!stream, messages: msgs,
        // anti-loop: repetition/frequency penalties + hard token cap on every QAI2 call
        options: { temperature: Math.min(1.3, Math.max(0, +temperature || 0.7)), num_predict: Math.min(CAPS.chat_max_tokens, +max_tokens || CAPS.chat_max_tokens),
          repeat_penalty: CAPS.repeat_penalty, repeat_last_n: CAPS.repeat_last_n, frequency_penalty: CAPS.frequency_penalty, presence_penalty: CAPS.presence_penalty } }) });
  } catch (e) {
    clearTimeout(timer);
    return res.status(504).json({ error: e.name === 'AbortError' ? 'QAI2 (Modal) did not respond in time — it may be cold-starting or down.' : 'QAI2 unreachable: ' + (e.message || e) });
  }
  if (!r.ok) { clearTimeout(timer); const txt = await r.text().catch(() => ''); return res.status(502).json({ error: 'QAI2 returned HTTP ' + r.status + (txt ? ': ' + txt.slice(0, 200) : '') }); }
  res.statusCode = 200;
  res.setHeader('content-type', stream ? 'application/x-ndjson; charset=utf-8' : 'application/json');
  res.setHeader('cache-control', 'no-store'); res.setHeader('x-accel-buffering', 'no');
  if (!stream) { // non-streaming: cut degenerate tails before returning
    clearTimeout(timer); const j = await r.json().catch(() => ({}));
    if (j.message?.content) { const c = cutDegenerate(j.message.content); j.message.content = c.text; if (c.cut) j.cut = true; }
    return res.end(JSON.stringify(j));
  }
  // streaming: forward NDJSON line by line, watching the accumulated text for token-level loops; cut mid-stream
  let acc = '', buf = '', lines = 0; const dec = new TextDecoder();
  try { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
        try { const o = JSON.parse(line); acc += o.message?.content || ''; } catch (_) {}
        res.write(line + '\n');
        if (++lines % 16 === 0 && acc.length > 200 && detectDegenerate(acc).degenerate) {
          ac.abort(); res.write(JSON.stringify({ done: true, cut: true, reason: 'degenerate repetition stopped by Nexus loop guard' }) + '\n'); return;
        }
      }
    }
    if (buf.trim()) res.write(buf.endsWith('\n') ? buf : buf + '\n'); }
  catch (e) { try { res.write(JSON.stringify({ error: 'stream interrupted: ' + (e.message || e) }) + '\n'); } catch (_) {} }
  finally { clearTimeout(timer); res.end(); }
}
