// Model order: Modal QAI2 (josephdougherty483/qai2, circuit breaker), then Gemini (_lib/gemini.js),
// then the Vercel AI Gateway backup (gpt-4o-mini). via: 'qai2' (Modal QAI2 only) | 'gemini' | 'backup'.
// Guards: circuit breaker on Modal, repetition/frequency penalties, max-token caps, degenerate-repetition cut,
// near-duplicate reply detection with one regeneration at higher temperature + a do-not-repeat instruction.
import { kvGet, kvUpdate } from './store.js';
import { CAPS, cutDegenerate, nearDuplicate, NO_REPEAT } from './antiloop.js';
import { generate as geminiGenerate, hasKey as geminiHasKey } from './gemini.js';
import { withReasoningProtocol, enforcePathSearchAnswer } from './reasoning.js';

const QAI2_BASE = () => (process.env.QAI2_BASE || 'https://mastercyril--qai-service-ollamamultiserver-serve.modal.run').replace(/\/$/, '');
const QAI2_MODEL = () => process.env.QAI2_MODEL || 'josephdougherty483/qai2';
const GATEWAY = 'https://ai-gateway.vercel.sh/v1/chat/completions';
const BACKUP_MODEL = () => process.env.BACKUP_MODEL || 'openai/gpt-4o-mini';
// Modal cold start (container boot + loading the 2 GB gguf into VRAM) measured at ~53 s on 2026-11-11, warm replies ~0.4-3 s.
// A chat turn therefore gives QAI2 up to QAI2_TIMEOUT_MS (default 90 s) before falling back, instead of 25 s.
export const QAI2_TIMEOUT_MS = () => +(process.env.QAI2_TIMEOUT_MS || 150000);

async function withTimeout(ms, fn) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { return await fn(ac.signal); } finally { clearTimeout(t); }
}

// ---------- circuit breaker for Modal (persisted in the store so all function instances share it) ----------
const BREAKER = { failuresToOpen: 2, baseMs: 2 * 60e3, maxMs: 30 * 60e3 };
let localBreaker = null;
export async function breakerState() { return localBreaker || (localBreaker = await kvGet('breaker', { fails: 0, open_until: 0 }).catch(() => ({ fails: 0, open_until: 0 }))); }
export async function breakerAllows() { const b = await breakerState(); return !(b.open_until > Date.now()); }
export async function breakerRecord(ok, err) {
  const fn = (b) => {
    b = b || {};
    if (ok) return { fails: 0, open_until: 0, last_ok: new Date().toISOString(), opens: b.opens || 0 };
    const fails = (b.fails || 0) + 1;
    const open = fails >= BREAKER.failuresToOpen ? Math.min(BREAKER.maxMs, BREAKER.baseMs * 2 ** Math.min(4, fails - BREAKER.failuresToOpen)) : 0;
    return { ...b, fails, open_until: open ? Date.now() + open : 0, last_error: String(err || '').slice(0, 200), last_fail: new Date().toISOString(), opens: (b.opens || 0) + (open ? 1 : 0) };
  };
  const prev = await breakerState(); const next = fn(prev);
  if (ok && !prev.fails && !prev.open_until) { localBreaker = next; return next; } // nothing to persist
  localBreaker = next;
  await kvUpdate('breaker', (b) => fn(b), { fails: 0, open_until: 0 }).catch(() => {});
  return next;
}
export function _resetBreaker() { localBreaker = null; }

async function qai2(messages, { json, timeoutMs, temperature, maxTokens }) {
  return withTimeout(timeoutMs, async (signal) => {
    const msgs = withReasoningProtocol(messages);
    const r = await fetch(QAI2_BASE() + '/api/chat', {
      method: 'POST', signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: QAI2_MODEL(), stream: false, messages: msgs, ...(json ? { format: 'json' } : {}),
        options: { temperature, num_predict: maxTokens, repeat_penalty: CAPS.repeat_penalty, repeat_last_n: CAPS.repeat_last_n, frequency_penalty: CAPS.frequency_penalty, presence_penalty: CAPS.presence_penalty } }),
    });
    if (!r.ok) throw new Error('QAI2 HTTP ' + r.status);
    const j = await r.json();
    const text = j.message?.content ?? '';
    if (!text.trim()) throw new Error('QAI2 empty reply');
    return text;
  });
}

// Keep-warm / pre-warm: an empty Ollama chat loads QAI2 into VRAM without generating. Called by the web app on page
// load (/api/runner?op=warm), so the model is usually warm by the time the first message is sent. Success closes the
// circuit breaker so QAI2 is tried again immediately.
export async function warmQai2({ timeoutMs = 170000 } = {}) {
  const t0 = Date.now();
  try {
    const r = await withTimeout(timeoutMs, (signal) => fetch(QAI2_BASE() + '/api/chat', { method: 'POST', signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: QAI2_MODEL(), messages: [], stream: false, keep_alive: process.env.QAI2_KEEP_ALIVE || '30m' }) }));
    if (!r.ok) throw new Error('QAI2 HTTP ' + r.status);
    const j = await r.json().catch(() => ({}));
    await breakerRecord(true).catch(() => {});
    return { ok: true, model: QAI2_MODEL(), loaded: j.done_reason === 'load' || j.done === true, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, model: QAI2_MODEL(), error: e.name === 'AbortError' ? 'timeout' : String(e.message || e).slice(0, 160), ms: Date.now() - t0 };
  }
}

async function backup(messages, { json, timeoutMs, temperature, maxTokens }) {
  const key = process.env.AI_GATEWAY_API_KEY;
  if (!key) throw new Error('backup model not configured (AI_GATEWAY_API_KEY)');
  const call = () => withTimeout(timeoutMs, async (signal) => {
    const r = await fetch(GATEWAY, {
      method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: BACKUP_MODEL(), messages, stream: false, temperature, max_tokens: maxTokens,
        frequency_penalty: CAPS.frequency_penalty, presence_penalty: CAPS.presence_penalty, ...(json ? { response_format: { type: 'json_object' } } : {}) }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const msg = j.error?.message || 'gateway HTTP ' + r.status; throw Object.assign(new Error(msg), { status: r.status, retryAfter: Number(r.headers.get('retry-after')) || Number((msg.match(/retry after (\d+)s/i) || [])[1]) || 0 }); }
    return j.choices?.[0]?.message?.content ?? '';
  });
  // rate limit (429): wait once for Retry-After (max 25 s) and try again, so a burst does not drop a reply
  for (let i = 0; ; i++) {
    try { return await call(); }
    catch (e) { if (i >= 2 || e.status !== 429) throw e; await new Promise((res) => setTimeout(res, Math.min(25, Math.max(2, e.retryAfter || 10)) * 1000 + 300)); }
  }
}
async function gemini(messages, { json, timeoutMs, maxTokens }) {
  const r = await geminiGenerate(messages, { json, maxTokens, timeoutMs }); // no temperature: Gemini defaults
  return { text: r.text, model: r.model };
}
export const _models = { gemini, qai2, backup };
export const geminiEnabled = () => geminiHasKey() || _models.gemini !== gemini;

async function once(messages, o) {
  const t0 = Date.now(); const errors = [];
  const useG = !o.backupOnly && geminiEnabled();
  const useQ = !o.backupOnly && await breakerAllows();
  if (!useQ && !o.backupOnly) { errors.push('modal: circuit open (Modal recently failing), skipped'); warmQai2({ timeoutMs: 170000 }).catch(() => {}); } // re-warm in the background so the next turn can use QAI2
  const order = [['qai2', 'qai2', useQ], ['gemini', 'gemini', useG], ['backup', 'backup', true]];
  for (const [via, fnName, on] of order) {
    if (!on) continue;
    try {
      // Timeouts stay with the engine: Modal keeps timeoutMs, Gemini stays capped at 25s, backup at 30s.
      const tm = fnName === 'backup' ? 30000 : fnName === 'gemini' ? Math.min(o.timeoutMs, 25000) : (o.qai2TimeoutMs || o.timeoutMs);
      let raw = await _models[fnName](messages, { ...o, timeoutMs: tm });
      const model = typeof raw === 'object' && raw ? raw.model : undefined; let text = typeof raw === 'object' && raw ? raw.text : raw;
      if (fnName === 'qai2') await breakerRecord(true);
      const c = cutDegenerate(text); text = c.text;
      let scheduleEnforced = false;
      if (!o.json) {
        const blob = (messages || []).filter((m) => m.role === 'user').map((m) => String(m.content || '')).join('\n');
        const e = enforcePathSearchAnswer(blob, text);
        text = e.text; scheduleEnforced = e.enforced;
      }
      const out = { text, via, engine: fnName === 'gemini' ? 'gemini' : fnName === 'qai2' ? 'modal-ollama' : 'gateway', model: model || (fnName === 'qai2' ? QAI2_MODEL() : fnName === 'backup' ? BACKUP_MODEL() : undefined), ms: Date.now() - t0, cut: (c.cut && !scheduleEnforced) || undefined, ...(scheduleEnforced ? { schedule_enforced: true } : {}) };
      if (o.json) { out.data = parseJsonLoose(text); if (!out.data) { errors.push(via + ': reply was not JSON'); continue; } }
      if (errors.length) out.notes = errors.slice();
      return out;
    } catch (e) {
      const msg = e.name === 'AbortError' ? 'timeout' : e.message;
      errors.push(via + ': ' + String(msg).slice(0, 300));
      if (fnName === 'qai2') await breakerRecord(false, msg);
    }
  }
  const err = new Error('all models failed: ' + errors.join(' | ')); err.status = 502; throw err;
}

// complete(messages, {json, avoid:[previous assistant replies]}) -> { text, data?, via, ms, regenerated?, dup? }
export const LOOP_BREAK = 'I just gave you that same answer, so repeating it again would only put us in a loop. Want me to expand on it, explain it another way, or move on to something new?';
export async function complete(messages, { json = false, timeoutMs = 45000, qai2TimeoutMs, temperature, maxTokens, avoid = [], backupOnly = false } = {}) {
  const base = { json, timeoutMs, qai2TimeoutMs, backupOnly, temperature: temperature ?? (json ? 0.2 : 0.7), maxTokens: Math.min(maxTokens || CAPS.max_tokens, CAPS.chat_max_tokens) };
  const first = await once(messages, base);
  if (json || !avoid.length) return first;
  const d = nearDuplicate(first.text, avoid);
  if (!d.dup) return first;
  // anti-loop: regenerate ONCE (never more) with higher temperature and an explicit instruction
  const msgs = [...messages.slice(0, -1), { role: 'system', content: NO_REPEAT + `\nPrevious reply to avoid (do not reuse its wording):\n"""${String(avoid.slice(-4)[d.index] || '').slice(0, 800)}"""` }, messages[messages.length - 1]];
  try {
    const second = await once(msgs, { ...base, temperature: Math.min(1.2, base.temperature + 0.35) });
    const d2 = nearDuplicate(second.text, avoid);
    const out = { ...second, ms: first.ms + second.ms, regenerated: true, dup: { first: d.score, second: d2.score } };
    // still a near-copy after the single regeneration: break the loop instead of sending the same text again
    if (d2.dup) Object.assign(out, { text: LOOP_BREAK, loop_broken: true });
    return out;
  } catch { return { ...first, dup: { first: d.score }, regen_failed: true }; }
}

export function parseJsonLoose(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch {}
  const m = String(text).match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  return null;
}
