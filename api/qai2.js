// Nexus → QAI2 proxy. Forwards chat to the QAI2 Ollama server on Modal and streams the
// NDJSON reply back. Same-origin for the browser (no CORS), no secrets in client JS.
export const config = { maxDuration: 300 };
import { CAPS, detectDegenerate, cutDegenerate } from './_lib/antiloop.js';
import { generate as geminiGenerate, status as geminiStatus, sroute, systemPrompt, triggeredSkills, hasKey } from './_lib/gemini.js';
import { listSkills } from './_lib/skills.js';
import { health as qai2Health, noteFailure, noteSuccess, probeModal, backupAnswer, replyPlain, cfConfigured, colabUrl } from './_lib/engines.js';
import { withReasoningProtocol, detectPathSearch, enforcePathSearchAnswer } from './_lib/reasoning.js';
// Foundation model is Modal QAI2 (josephdougherty483/qai2). Gemini is the fallback when Modal fails.
// ?engine=modal is Modal only. ?engine=gemini tries Gemini first, then Modal if Gemini fails.
// Gemini replies are sent in the same NDJSON shape Ollama uses.
const BASE = (process.env.QAI2_BASE || 'https://mastercyril--qai-service-ollamamultiserver-serve.modal.run').replace(/\/$/, '');
const DEFAULT_MODEL = process.env.QAI2_MODEL || 'josephdougherty483/qai2';

function requestedEngine(req) {
  const e = req.query?.engine;
  const v = Array.isArray(e) ? e[0] : e;
  return v === 'modal' || v === 'gemini' ? v : '';
}
function headerSafe(e) { return String(e?.message || e).replace(/[^\x20-\x7e]/g, ' ').slice(0, 200); }
function httpFail(status, message) { const err = new Error(message); err.status = status; return err; }
function userText(msgs) { return (msgs || []).filter((m) => m.role === 'user').map((m) => String(m.content || '')).join('\n'); }
function finishAnswer(msgs, text) {
  const c = cutDegenerate(text);
  const e = enforcePathSearchAnswer(userText(msgs), c.text);
  return { text: e.text, cut: !!(c.cut && !e.enforced), enforced: !!e.enforced };
}

async function replyGemini(res, msgs, { stream, max_tokens }) {
  const t0 = Date.now();
  const last = [...msgs].reverse().find(m => m.role === 'user')?.content || '';
  const route = sroute(last); const skills = await listSkills().catch(() => []);
  const v18 = systemPrompt(route, skills, triggeredSkills(last, skills).map(x => x.id));
  const g = await geminiGenerate([{ role: 'system', content: v18 }, ...msgs], { maxTokens: Math.min(CAPS.chat_max_tokens, +max_tokens || CAPS.chat_max_tokens), timeoutMs: 25000 });
  const f = finishAnswer(msgs, g.text); const ms = Date.now() - t0;
  const done = { model: 'qai2-v18/' + g.model, engine: 'gemini', done: true, done_reason: 'stop', total_duration: ms * 1e6, eval_count: Math.ceil(f.text.length / 4), eval_duration: ms * 1e6, sroute: { winner: route.winner, qas: +route.qas.toFixed(3), r18: +route.r18.toFixed(3), gate: route.gate }, ...(f.cut ? { cut: true } : {}), ...(f.enforced ? { schedule_enforced: true } : {}) };
  if (stream) { res.setHeader('content-type', 'application/x-ndjson'); res.write(JSON.stringify({ model: done.model, message: { role: 'assistant', content: f.text }, done: false }) + '\n'); res.write(JSON.stringify(done) + '\n'); return res.end(); }
  return res.status(200).json({ ...done, message: { role: 'assistant', content: f.text } });
}

// Returns after the Modal response is written. Throws before any body bytes on connect / HTTP failure
// so the caller can fall through to Gemini.
async function replyModal(req, res, msgs, { model, stream, temperature, max_tokens }) {
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 285000);
  if (typeof req.on === 'function') req.on('close', () => { if (!res.writableEnded) ac.abort(); });
  let r;
  try {
    r = await fetch(BASE + '/api/chat', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: model || DEFAULT_MODEL, stream: !!stream, messages: msgs,
        // anti-loop: repetition/frequency penalties + hard token cap on every QAI2 call
        options: { temperature: Math.min(1.3, Math.max(0, +temperature || 0.7)), num_predict: Math.min(CAPS.chat_max_tokens, +max_tokens || CAPS.chat_max_tokens),
          repeat_penalty: CAPS.repeat_penalty, repeat_last_n: CAPS.repeat_last_n, frequency_penalty: CAPS.frequency_penalty, presence_penalty: CAPS.presence_penalty } }) });
  } catch (e) {
    clearTimeout(timer);
    throw httpFail(504, e.name === 'AbortError' ? 'QAI2 (Modal) did not respond in time — it may be cold-starting or down.' : 'QAI2 unreachable: ' + (e.message || e));
  }
  if (!r.ok) { clearTimeout(timer); const txt = await r.text().catch(() => ''); throw httpFail(502, 'QAI2 returned HTTP ' + r.status + (txt ? ': ' + txt.slice(0, 200) : '')); }
  res.statusCode = 200;
  res.setHeader('content-type', stream ? 'application/x-ndjson; charset=utf-8' : 'application/json');
  res.setHeader('cache-control', 'no-store'); res.setHeader('x-accel-buffering', 'no');
  if (!stream) { // non-streaming: cut degenerate tails, then keep a path-search reply on the helper schedule
    clearTimeout(timer); const j = await r.json().catch(() => ({}));
    if (j.message?.content) { const f = finishAnswer(msgs, j.message.content); j.message.content = f.text; if (f.cut) j.cut = true; if (f.enforced) j.schedule_enforced = true; }
    return res.end(JSON.stringify(j));
  }
  if (detectPathSearch(userText(msgs))) {
    // Buffer the moving-key reply, then publish the helper schedule if the model invented another one.
    let acc = '', buf = ''; const dec = new TextDecoder();
    try {
      const rd = r.body.getReader();
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
          try { const o = JSON.parse(line); acc += o.message?.content || ''; } catch (_) {}
        }
      }
    } catch (_) { /* partial text still goes through the schedule check */ }
    clearTimeout(timer);
    const f = finishAnswer(msgs, acc);
    res.write(JSON.stringify({ model: model || DEFAULT_MODEL, message: { role: 'assistant', content: f.text }, done: false }) + '\n');
    res.write(JSON.stringify({ done: true, ...(f.cut ? { cut: true } : {}), ...(f.enforced ? { schedule_enforced: true } : {}) }) + '\n');
    return res.end();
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

// Upload fallback for pictures: Vercel AI Gateway vision model (gpt-4o-mini), same NDJSON shape as Ollama.
async function replyGatewayVision(res, msgs, { stream, max_tokens }, req) {
  // API key when set; otherwise the deployment's Vercel OIDC token (AI Gateway accepts either).
  const key = process.env.AI_GATEWAY_API_KEY || req?.headers?.['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN; if (!key) throw new Error('AI_GATEWAY_API_KEY not set');
  const sniff = (b) => { const h = String(b || '').slice(0, 16); return h.startsWith('iVBOR') ? 'image/png' : h.startsWith('/9j/') ? 'image/jpeg' : h.startsWith('R0lGOD') ? 'image/gif' : h.startsWith('UklGR') ? 'image/webp' : 'image/png'; };
  const toPart = (img) => { const s = String(img || ''); const m = /^data:(image\/[a-z+]+);base64,(.*)$/s.exec(s); return { type: 'image_url', image_url: { url: m ? s : `data:${sniff(s)};base64,${s.replace(/\s+/g, '')}` } }; };
  const messages = msgs.map((m) => (Array.isArray(m.images) && m.images.length ? { role: m.role, content: [{ type: 'text', text: String(m.content || 'Please review the attached image(s).') }, ...m.images.slice(0, 4).map(toPart)] } : { role: m.role, content: m.content }));
  const t0 = Date.now(); const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 45000);
  let j;
  try {
    const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: process.env.VISION_MODEL || 'openai/gpt-4o-mini', messages, stream: false, max_tokens: Math.min(CAPS.chat_max_tokens, +max_tokens || CAPS.chat_max_tokens) }) });
    j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || 'gateway HTTP ' + r.status);
  } finally { clearTimeout(timer); }
  const f = finishAnswer(msgs, j.choices?.[0]?.message?.content || ''); if (!f.text) throw new Error('vision reply empty');
  const ms = Date.now() - t0;
  const done = { model: 'vision/' + (j.model || 'gpt-4o-mini'), engine: 'gateway-vision', done: true, done_reason: 'stop', total_duration: ms * 1e6, ...(f.cut ? { cut: true } : {}) };
  if (stream) { res.setHeader('content-type', 'application/x-ndjson'); res.write(JSON.stringify({ model: done.model, message: { role: 'assistant', content: f.text }, done: false }) + '\n'); res.write(JSON.stringify(done) + '\n'); return res.end(); }
  return res.status(200).json({ ...done, message: { role: 'assistant', content: f.text } });
}

async function tryGemini(res, msgs, opts) {
  if (!hasKey()) return false;
  try { await replyGemini(res, msgs, opts); return true; }
  catch (e) { res.setHeader('x-qai2-gemini-error', headerSafe(e)); return false; }
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    // health probe: /api/qai2?probe=1 -> Modal is the foundation engine when it is up; Gemini status is still reported
    const t0 = Date.now();
    const modalProbe = async () => { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 6000);
      try { const r = await fetch(BASE + '/api/tags', { signal: ac.signal, redirect: 'manual' });
        const body = r.status === 200 ? await r.json().catch(() => null) : null;
        return { ok: r.status === 200, status: r.status, ms: Date.now() - t0, models: body?.models?.map(m => m.name) || null };
      } catch (e) { return { ok: false, status: 0, ms: Date.now() - t0, error: e.name === 'AbortError' ? 'Modal QAI2 did not answer within 6s (cold start or server down)' : String(e.message || e) }; }
      finally { clearTimeout(t); } };
    const [gemini, modal] = await Promise.all([geminiStatus(), modalProbe()]);
    const engine = modal.ok ? 'modal' : (gemini.configured && gemini.ok ? 'gemini' : 'none');
    const h = await qai2Health();
    return res.status(200).json({ ok: engine !== 'none', engine, gemini, modal, outage: h, backups: { cloudflare: await cfConfigured(), colab: !!(await colabUrl()) }, ms: Date.now() - t0 });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });
  const { messages, model, stream = true, temperature, max_tokens } = req.body || {};
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'messages required' });
  const msgs = withReasoningProtocol(messages.slice(-24).map(m => ({ role: m.role, content: String(m.content || '').slice(0, 60000), ...(m.images ? { images: m.images } : {}) })));
  const opts = { model, stream, temperature, max_tokens };
  // ?engine=backup lets the owner exercise the failover on demand.
  if (String(req.query?.engine || '') === 'backup') {
    try {
      const b = await backupAnswer(msgs, { maxTokens: Math.min(CAPS.chat_max_tokens, +max_tokens || CAPS.chat_max_tokens) });
      if (!b) return res.status(503).json({ error: 'no backup engine answered' });
      return replyPlain(res, b.text, { stream: !!opts.stream, model: b.model || 'backup', engine: b.engine || 'cloudflare', ms: b.ms || 0 });
    } catch (e) { return res.status(503).json({ error: 'backup failed: ' + headerSafe(e) }); }
  }
  const want = requestedEngine(req);
  // Uploaded pictures: the QAI2 gguf build is text-only, so image turns are answered by the
  // Gemini vision path ONLY (uploads). Gemini is never used for plain text turns.
  const hasImages = msgs.some(m => Array.isArray(m.images) && m.images.length);

  if (hasImages && want !== 'modal') {
    if (await tryGemini(res, msgs, opts)) return;
    // Gemini vision failed or timed out: answer the picture with the gateway vision model instead of a 502
    try { return await replyGatewayVision(res, msgs, opts, req); }
    catch (e) { res.setHeader('x-qai2-vision-error', headerSafe(e)); }
    return res.status(502).json({ error: 'Image viewing engine unavailable — try again in a moment.' });
  }

  if (want === 'gemini') {
    if (await tryGemini(res, msgs, opts)) return;
    try { return await replyModal(req, res, msgs, opts); }
    catch (e) { return res.status(e.status || 502).json({ error: e.message || String(e) }); }
  }

  // Main model is QAI2 on Modal. A cold start is not an outage: when the first call fails we
  // probe with a long window and retry once before treating it as down. Only after two real
  // failures does the chain move to the backup engines (Cloudflare, then the Colab notebook).
  const st0 = await qai2Health();
  const downNow = st0.down;
  if (!downNow) {
    try {
      const out = await replyModal(req, res, msgs, opts);
      await noteSuccess();
      return out;
    } catch (e) {
      if (!res.headersSent) {
        const kind = Number(e.status) === 504 || Number(e.status) === 0 || Number(e.status) >= 500;
        if (kind) {
          const probe = await probeModal(BASE, 35000);
          if (probe.ok) {
            try { const out2 = await replyModal(req, res, msgs, opts); await noteSuccess(); return out2; }
            catch (e2) { res.setHeader('x-qai2-modal-error', headerSafe(e)); await noteFailure(e2); }
          } else {
            await noteFailure(e);
          }
        } else { await noteFailure(e); }
      }
    }
  }
  if (res.headersSent) return;
  const t0 = Date.now();
  try {
    const b = await backupAnswer(msgs, { maxTokens: Math.min(CAPS.chat_max_tokens, +opts.max_tokens || CAPS.chat_max_tokens) });
    res.setHeader('x-qai2-backup', b.engine);
    return replyPlain(res, b.text, { stream: !!opts.stream, model: 'qai2-backup/' + b.model, engine: b.engine, ms: Date.now() - t0 });
  } catch (e) {
    res.setHeader('x-qai2-backups', headerSafe(e));
    return res.status(502).json({ error: 'QAI2 is down and no backup engine answered. ' + headerSafe(e), backups: e.tried || [] });
  }
}
