// Backup engines for QAI2, plus the rule that matters: a cold start is not an outage.
// Order when Modal is genuinely down: Cloudflare Workers AI, then the Colab notebook,
// then the caller's own backup. Every engine here speaks plain text; qai2.js wraps replies.
import { kvGet, kvUpdate } from './store.js';
import { cutDegenerate } from './antiloop.js';

const safe = (e) => String((e && e.message) || e).replace(/[^\x20-\x7e]/g, ' ').slice(0, 180);

/* ---------- outage state: two strikes, then a two minute rest ---------- */
const DOWN_KEY = 'qai2_health';
export async function health() {
  const st = await kvGet(DOWN_KEY, { fails: 0, downUntil: 0, last: '' }).catch(() => ({ fails: 0, downUntil: 0, last: '' }));
  return { fails: Number(st.fails || 0), downUntil: Number(st.downUntil || 0), last: String(st.last || ''), down: Number(st.downUntil || 0) > Date.now() };
}
export async function noteFailure(why) {
  const st = await health();
  const fails = st.fails + 1;
  const downUntil = fails >= 2 ? Date.now() + 120000 : 0;
  await kvUpdate(DOWN_KEY, () => ({ fails, downUntil, last: safe(why), at: new Date().toISOString() })).catch(() => {});
  return { fails, downUntil };
}
export async function noteSuccess() {
  await kvUpdate(DOWN_KEY, () => ({ fails: 0, downUntil: 0, last: '', at: new Date().toISOString() })).catch(() => {});
}

/* Warm-up tolerant probe: a slow start is still alive, so give it a long window. */
export async function probeModal(base, budgetMs = 35000) {
  const t0 = Date.now();
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), budgetMs);
  try {
    const r = await fetch(base.replace(/\/$/, '') + '/api/tags', { signal: ac.signal, redirect: 'manual' });
    const ok = r.status === 200;
    return { ok, status: r.status, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - t0, error: e.name === 'AbortError' ? 'no answer in ' + Math.round(budgetMs / 1000) + 's' : safe(e) };
  } finally { clearTimeout(t); }
}

/* ---------- Cloudflare Workers AI ---------- */
/* Credentials may come from the project environment or from the brain store,
 * so a key can be switched on without a redeploy. */
export async function cfCreds() {
  const envAcc = process.env.CF_ACCOUNT_ID, envTok = process.env.CF_API_TOKEN;
  if (envAcc && envTok) return { account: envAcc, token: envTok, model: process.env.CF_MODEL || '', worker_url: process.env.CF_WORKER_URL || '', worker_key: process.env.CF_WORKER_KEY || '' };
  const st = await kvGet('cf', {}).catch(() => ({}));
  return { account: (st && st.account) || '', token: (st && st.token) || '', model: (st && st.model) || '', worker_url: (st && st.worker_url) || '', worker_key: (st && st.worker_key) || '' };
}
export const cfConfigured = async () => { const c = await cfCreds(); return !!(c.worker_url || (c.account && c.token)); };

/* A deployed Worker needs no account id or token at call time: its URL is the engine.
 * The shared key keeps it from becoming a public free-for-all. */
export async function cfWorkerChat(messages, { maxTokens = 1200, timeoutMs = 45000 } = {}) {
  const c = await cfCreds();
  if (!c.worker_url) throw new Error('no worker url saved');
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(c.worker_url.replace(/\/+$/, '') + '/v1/chat/completions', {
      method: 'POST', signal: ac.signal,
      headers: { 'content-type': 'application/json', ...(c.worker_key ? { 'x-nexus-key': c.worker_key } : {}) },
      body: JSON.stringify({ messages, max_tokens: maxTokens, stream: false })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((d && d.error) || ('worker HTTP ' + r.status));
    const text = (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || '';
    if (!text) throw new Error('the worker returned nothing');
    return { text, model: d.model || 'cloudflare-worker', engine: 'cloudflare' };
  } finally { clearTimeout(t); }
}
export async function cfChat(messages, opts = {}) {
  const c0 = await cfCreds();
  if (c0.worker_url) return cfWorkerChat(messages, opts);
  const { maxTokens = 1200, timeoutMs = 45000 } = opts;
  const cred = c0;
  if (!cred.account || !cred.token) throw new Error('cloudflare is not configured');
  const model = cred.model || process.env.CF_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch('https://api.cloudflare.com/client/v4/accounts/' + cred.account + '/ai/run/' + model, {
      method: 'POST', signal: ac.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cred.token },
      body: JSON.stringify({ messages, max_tokens: maxTokens })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) throw new Error((d.errors && d.errors[0] && d.errors[0].message) || ('cloudflare HTTP ' + r.status));
    const text = (d.result && (d.result.response || d.result.text)) || '';
    if (!text) throw new Error('cloudflare returned nothing');
    return { text, model, engine: 'cloudflare' };
  } finally { clearTimeout(t); }
}

/* ---------- Colab notebook backup ---------- */
export async function colabUrl() {
  if (process.env.COLAB_URL) return String(process.env.COLAB_URL);
  const st = await kvGet('colab', {}).catch(() => ({}));
  return (st && st.url) || '';
}
export async function colabChat(messages, { maxTokens = 1200, timeoutMs = 70000 } = {}) {
  const url = await colabUrl();
  if (!url) throw new Error('the colab backup is not pointed at anything');
  const base = url.replace(/\/+$/, '');
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    // The notebook serves Ollama, so its native /api/chat is the one that answers.
    // The OpenAI shape stays as a fallback in case the runtime is swapped.
    const r = await fetch(base + '/api/chat', {
      method: 'POST', signal: ac.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.COLAB_MODEL || 'josephdougherty483/qai2', messages, stream: false, options: { num_predict: maxTokens } })
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d && d.message && d.message.content) return { text: d.message.content, model: d.model || 'qai2-colab', engine: 'colab' };
    const r2 = await fetch(base + '/v1/chat/completions', {
      method: 'POST', signal: ac.signal,
      headers: { 'content-type': 'application/json', ...(process.env.COLAB_KEY ? { authorization: 'Bearer ' + process.env.COLAB_KEY } : {}) },
      body: JSON.stringify({ model: process.env.COLAB_MODEL || 'qai2', messages, max_tokens: maxTokens, stream: false })
    });
    const d2 = await r2.json().catch(() => ({}));
    if (!r2.ok) throw new Error('colab HTTP ' + r2.status);
    const text = (d2.choices && d2.choices[0] && d2.choices[0].message && d2.choices[0].message.content) || d2.response || '';
    if (!text) throw new Error('the colab backup returned nothing');
    return { text, model: 'qai2-colab', engine: 'colab' };
  } finally { clearTimeout(t); }
}

/* First backup that answers, with what went wrong kept for the header. */
export async function backupAnswer(messages, opts = {}) {
  const tried = [];
  if (await cfConfigured()) {
    try { return await cfChat(messages, opts); } catch (e) { tried.push('cloudflare: ' + safe(e)); }
  } else tried.push('cloudflare: not configured');
  try { return await colabChat(messages, opts); } catch (e) { tried.push('colab: ' + safe(e)); }
  const err = new Error('no backup engine answered (' + tried.join(' | ') + ')');
  err.tried = tried;
  throw err;
}

/* Write an Ollama-shaped NDJSON reply so the client needs no special case. */
export function replyPlain(res, text, { stream = true, model = 'backup', engine = 'backup', ms = 0 } = {}) {
  const c = cutDegenerate(text);
  const body = c.text;
  const done = { model, engine, done: true, done_reason: 'stop', total_duration: ms * 1e6, eval_count: Math.ceil(body.length / 4), eval_duration: ms * 1e6, ...(c.cut ? { cut: true } : {}) };
  if (stream) {
    res.setHeader('content-type', 'application/x-ndjson');
    res.write(JSON.stringify({ model, message: { role: 'assistant', content: body }, done: false }) + '\n');
    res.write(JSON.stringify(done) + '\n');
    return res.end();
  }
  return res.status(200).json({ ...done, message: { role: 'assistant', content: body } });
}
