// /api/qai2 engine order: Modal QAI2 first, Gemini only as fallback. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
delete process.env.BLOB_READ_WRITE_TOKEN;
process.env.NEXUS_STORE = 'memory';
process.env.GEMINI_API_KEY = 'k-test-0123456789abcdefghij';
delete process.env.QAI2_BASE; delete process.env.QAI2_MODEL;

const qai2 = (await import('../api/qai2.js')).default;
const gem = await import('../api/_lib/gemini.js');

const MODAL = 'https://mastercyril--qai-service-ollamamultiserver-serve.modal.run';
const hits = [];

function jsonRes(status, body) {
  return { ok: status >= 200 && status < 300, status, statusText: '', json: async () => body, text: async () => JSON.stringify(body) };
}

function ndjsonStream(chunks) {
  const lines = chunks.map((c) => JSON.stringify({ message: { content: c } }) + '\n');
  let i = 0;
  return { getReader() { return { async read() { if (i >= lines.length) return { done: true }; return { done: false, value: new TextEncoder().encode(lines[i++]) }; } }; } };
}
function install({ tags = 200, chat = 200, gemini = 200, chatText = 'Ready', geminiText = 'from-gemini', chatStream = null } = {}) {
  hits.length = 0;
  gem._cooldown.clear();
  globalThis.fetch = async (url, o) => {
    const u = String(url);
    hits.push({ url: u, body: o?.body ? JSON.parse(o.body) : undefined });
    if (u === MODAL + '/api/tags') {
      if (tags !== 200) return jsonRes(tags, { error: 'down' });
      return jsonRes(200, { models: [{ name: 'josephdougherty483/qai2:latest' }] });
    }
    if (u === MODAL + '/api/chat') {
      if (chat === 'throw') throw Object.assign(new Error('connect ECONNREFUSED'), { name: 'Error' });
      if (chat !== 200) return jsonRes(chat, { error: 'modal down' });
      if (chatStream) return { ok: true, status: 200, body: ndjsonStream(chatStream), json: async () => ({}), text: async () => '' };
      return jsonRes(200, { model: 'josephdougherty483/qai2:latest', message: { role: 'assistant', content: chatText }, done: true });
    }
    if (u.startsWith('https://generativelanguage.googleapis.com/')) {
      if (u.includes(':generateContent')) {
        if (gemini !== 200) return jsonRes(gemini, { error: { message: 'overloaded' } });
        return jsonRes(200, { candidates: [{ content: { parts: [{ text: geminiText }] } }] });
      }
      if (gemini === 'status-down') return jsonRes(503, { error: { message: 'unavailable' } });
      return jsonRes(200, { models: [{ name: 'models/gemini-3.5-flash-lite' }, { name: 'models/gemini-3.8-flash' }] });
    }
    throw new Error('unexpected fetch ' + u);
  };
}

function invoke({ method = 'POST', query = {}, body } = {}) {
  return new Promise((resolve) => {
    const req = { method, query, headers: {}, body, on() {} };
    const res = {
      code: 200, h: {}, raw: '',
      setHeader(k, v) { this.h[k.toLowerCase()] = v; },
      status(c) { this.code = c; return this; },
      json(j) { resolve({ code: this.code, h: { ...this.h }, json: j }); return this; },
      write(s) { this.raw += s; },
      end(s) {
        if (s) this.raw += s;
        let json; try { json = JSON.parse(this.raw); } catch { /* ndjson */ }
        resolve({ code: this.statusCode || this.code, h: { ...this.h }, json, raw: this.raw });
      },
    };
    Promise.resolve(qai2(req, res)).catch((e) => resolve({ thrown: e }));
  });
}

const userMsg = { messages: [{ role: 'user', content: 'hi' }], stream: false };
const imgMsg = { messages: [{ role: 'user', content: 'what is in this picture?', images: ['aGVsbG8'] }], stream: false };
const modalHits = () => hits.filter((h) => h.url === MODAL + '/api/chat');
const geminiHits = () => hits.filter((h) => h.url.includes(':generateContent'));

test('probe reports modal when Modal is healthy, even if Gemini is also ok', async () => {
  install();
  const r = await invoke({ method: 'GET', query: { probe: '1' } });
  assert.equal(r.code, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.engine, 'modal');
  assert.equal(r.json.modal.ok, true);
  assert.deepEqual(r.json.modal.models, ['josephdougherty483/qai2:latest']);
  assert.equal(r.json.gemini.configured, true);
  assert.equal(r.json.gemini.ok, true);
  assert.equal(modalHits().length, 0);
});

test('probe reports gemini only when Modal is down and Gemini is ok', async () => {
  install({ tags: 503 });
  const r = await invoke({ method: 'GET', query: { probe: '1' } });
  assert.equal(r.json.engine, 'gemini');
  assert.equal(r.json.ok, true);
  assert.equal(r.json.modal.ok, false);
  assert.equal(r.json.gemini.ok, true);
});

test('probe reports none when Modal is down and Gemini is not configured', async () => {
  const prev = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  install({ tags: 503 });
  try {
    const r = await invoke({ method: 'GET', query: { probe: '1' } });
    assert.equal(r.json.engine, 'none');
    assert.equal(r.json.ok, false);
    assert.equal(r.json.gemini.configured, false);
    assert.equal(r.json.modal.ok, false);
  } finally { process.env.GEMINI_API_KEY = prev; }
});

test('POST defaults to Modal and does not call Gemini', async () => {
  install();
  const r = await invoke({ body: userMsg });
  assert.equal(r.code, 200);
  assert.equal(r.json.message.content, 'Ready');
  assert.equal(r.json.model, 'josephdougherty483/qai2:latest');
  assert.equal(modalHits().length, 1);
  assert.equal(modalHits()[0].body.model, 'josephdougherty483/qai2');
  assert.equal(modalHits()[0].body.stream, false);
  assert.equal(geminiHits().length, 0);
  assert.equal(r.h['x-qai2-gemini-error'], undefined);
});

test('POST surfaces the Modal error when Modal fails (QAI2 is the main model, no silent Gemini fallback for text)', async () => {
  install({ chat: 503, geminiText: 'gemini-fallback' });
  const r = await invoke({ body: userMsg });
  assert.equal(r.code, 502);
  assert.match(r.json.error, /HTTP 503/);
  assert.equal(modalHits().length, 1);
  assert.equal(geminiHits().length, 0);
});

test('POST ?engine=modal stays on Modal when it fails', async () => {
  install({ chat: 502 });
  const r = await invoke({ query: { engine: 'modal' }, body: userMsg });
  assert.equal(r.code, 502);
  assert.match(r.json.error, /HTTP 502/);
  assert.equal(modalHits().length, 1);
  assert.equal(geminiHits().length, 0);
});

test('POST with uploaded images goes to the Gemini vision path (uploads only), never Modal', async () => {
  install({ chatText: 'modal-text' });
  const r = await invoke({ body: imgMsg });
  assert.equal(r.code, 200);
  assert.equal(r.json.engine, 'gemini');
  assert.equal(r.json.message.content, 'from-gemini');
  assert.equal(modalHits().length, 0); // text-only QAI2 build: never sent images
  assert.equal(geminiHits().length, 1);
  // the image must reach Gemini as an inline_data part
  const g = geminiHits()[0];
  const parts = g.body?.contents?.[0]?.parts || [];
  assert.ok(parts.some((p) => p.inline_data?.data === 'aGVsbG8'));
});

test('POST with images reports 502 when the vision engine is down (no blind text-only answer)', async () => {
  install({ gemini: 503 });
  const r = await invoke({ body: imgMsg });
  assert.equal(r.code, 502);
  assert.match(r.json.error, /Image viewing engine unavailable/);
  assert.equal(modalHits().length, 0);
});

test('POST ?engine=gemini tries Gemini first and skips Modal when Gemini answers', async () => {
  install({ geminiText: 'gemini-only' });
  const r = await invoke({ query: { engine: 'gemini' }, body: userMsg });
  assert.equal(r.code, 200);
  assert.equal(r.json.engine, 'gemini');
  assert.equal(r.json.message.content, 'gemini-only');
  assert.equal(geminiHits().length, 1);
  assert.equal(modalHits().length, 0);
});

test('POST ?engine=gemini falls through to Modal when Gemini fails', async () => {
  install({ gemini: 503, chatText: 'modal-after-gemini' });
  const r = await invoke({ query: { engine: 'gemini' }, body: userMsg });
  assert.equal(r.code, 200);
  assert.equal(r.json.message.content, 'modal-after-gemini');
  assert.equal(geminiHits().length >= 1, true);
  assert.equal(modalHits().length, 1);
  assert.match(r.h['x-qai2-gemini-error'], /gemini failed/);
});

const KEY = 'A key is hidden in one of 7 boxes in a row. Each night it must move to an adjacent box. Each day you may open one box. How many days guarantee a catch?';

test('POST path-search replaces an invented schedule with the helper sequence', async () => {
  install({ chatText: 'Start at box 5, then 6, then 7, then 3, then 2. Guaranteed in 10 days.' });
  const r = await invoke({ body: { stream: false, messages: [{ role: 'user', content: KEY }] } });
  assert.equal(r.code, 200);
  assert.equal(r.json.schedule_enforced, true);
  assert.match(r.json.message.content, /Search schedule: 2, 3, 4, 5, 6, 6, 5, 4, 3, 2 \(10 days\)/);
  assert.doesNotMatch(r.json.message.content, /box 5/);
  assert.equal(modalHits().length, 1);
  assert.equal(geminiHits().length, 0);
});

test('POST path-search keeps an answer that already quotes the helper schedule', async () => {
  const quoted = 'Search schedule: 2, 3, 4, 5, 6, 6, 5, 4, 3, 2 (10 days).\nThe first sweep catches even starters.';
  install({ chatText: quoted });
  const r = await invoke({ body: { stream: false, messages: [{ role: 'user', content: KEY }] } });
  assert.equal(r.code, 200);
  assert.equal(r.json.message.content, quoted);
  assert.equal(r.json.schedule_enforced, undefined);
  assert.equal(modalHits().length, 1);
});

test('POST stream path-search emits the helper schedule instead of an invented one', async () => {
  install({ chatStream: ['Start at box 5. ', 'Then box 6 and box 7.'] });
  const r = await invoke({ body: { stream: true, messages: [{ role: 'user', content: KEY }] } });
  assert.equal(r.code, 200);
  assert.match(r.raw, /Search schedule: 2, 3, 4, 5, 6, 6, 5, 4, 3, 2 \(10 days\)/);
  assert.match(r.raw, /schedule_enforced/);
  assert.doesNotMatch(r.raw, /box 5/);
  assert.equal(modalHits().length, 1);
  assert.equal(geminiHits().length, 0);
});

test('POST reports the Modal failure when both Modal and Gemini are down', async () => {
  install({ chat: 'throw', gemini: 503 });
  const r = await invoke({ body: userMsg });
  assert.equal(r.code, 504);
  assert.match(r.json.error, /unreachable/);
  assert.equal(modalHits().length, 1);
  assert.equal(geminiHits().length, 0);
});
