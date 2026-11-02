// Offline tests for the Gemini QAI2 engine order, the v18 S-Route kernel, /api/sync and /api/mcp (both transports).
import test from 'node:test';
import assert from 'node:assert/strict';
delete process.env.BLOB_READ_WRITE_TOKEN; delete process.env.GEMINI_API_KEY; process.env.NEXUS_STORE = 'memory';
process.env.NEXUS_ADMIN_KEY = 'test-admin'; process.env.NEXUS_API_KEY = 'test-api-key';

const store = await import('../api/_lib/store.js');
const llm = await import('../api/_lib/llm.js');
const gem = await import('../api/_lib/gemini.js');
const sync = (await import('../api/sync.js')).default;
const chat = (await import('../api/chat.js')).default;
const runner = (await import('../api/runner.js')).default;
const mcpMod = await import('../api/mcp.js');
const { serve } = await import('./_server.mjs');

const calls = [];
function mock({ geminiFails = false, modalFails = false } = {}) {
  calls.length = 0;
  const reply = (via) => async (msgs, o) => {
    calls.push({ via, msgs, o });
    const sys = msgs[0]?.content || '';
    if (o?.json && /Extract durable memories/.test(sys)) return JSON.stringify({ memories: [] });
    const recalled = /Pixel 9 phone/.test(sys) ? ' I remember your Pixel 9 phone.' : '';
    return `Reply from ${via} #${calls.length}.${recalled}`;
  };
  llm._models.gemini = async (m, o) => { if (geminiFails) { calls.push({ via: 'gemini', fail: true }); throw new Error('gemini failed: 503'); } return { text: await reply('gemini')(m, o), model: 'gemini-3.8-flash' }; };
  llm._models.qai2 = async (m, o) => { if (modalFails) { calls.push({ via: 'modal', fail: true }); throw new Error('QAI2 HTTP 503'); } return reply('modal')(m, o); };
  llm._models.backup = reply('backup');
}
const reset = (o) => { store._memoryBackend._reset(); llm._resetBreaker(); mock(o); };
function invoke(h, { method = 'POST', query = {}, headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const req = { method, query, headers, body };
    const res = { code: 200, h: {}, setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(j) { resolve({ code: this.code, ...j }); return this; }, end() { resolve({ code: this.code }); } };
    h(req, res);
  });
}
const K = { 'x-nexus-key': 'test-api-key' };

test('gemini: v18 S-Route kernel matches NexusApp (softmax T=2.4, R18, gates) and skills trigger', () => {
  const r = gem.sroute('explain quantum entanglement and BB84 key distribution');
  assert.equal(r.version, '18.0.0-QAI2');
  assert.ok(Math.abs(Object.values(r.probabilities).reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok(r.qas >= 0 && r.qas <= 1 && r.focus >= 0 && r.focus <= 1);
  assert.ok(Math.abs(r.r18 - r.r * (1 + 0.04 * r.focus)) < 1e-9);
  assert.equal(r.gate, r.r18 >= 0.85 ? 'PASS' : r.r18 >= 0.78 ? 'ESCORT' : 'CALIBRATE');
  assert.deepEqual(gem.sroute('same text'), gem.sroute('same text')); // deterministic
  const trig = gem.triggeredSkills('BB84 key distribution', gem.DEFAULT_SKILLS).map((s) => s.id);
  assert.ok(trig.includes('bb84'));
  const p = gem.systemPrompt(r, gem.DEFAULT_SKILLS, trig);
  assert.match(p, /\[TRIGGERED\]/); assert.match(p, /S-Route/); assert.doesNotMatch(p, /temperature/i);
});

test('llm: order is Gemini (QAI2) -> Modal -> gpt-4o-mini; breaker only counts Modal', async () => {
  reset(); process.env.GEMINI_API_KEY = 'x';
  let r = await llm.complete([{ role: 'user', content: 'hi' }]);
  assert.equal(r.via, 'qai2'); assert.equal(r.engine, 'gemini'); assert.equal(r.model, 'gemini-3.8-flash'); assert.deepEqual(calls.map((c) => c.via), ['gemini']);
  reset({ geminiFails: true });
  r = await llm.complete([{ role: 'user', content: 'hi' }]);
  assert.equal(r.via, 'modal'); assert.deepEqual(calls.map((c) => c.via), ['gemini', 'modal']);
  reset({ geminiFails: true, modalFails: true });
  r = await llm.complete([{ role: 'user', content: 'hi' }]);
  assert.equal(r.via, 'backup'); assert.deepEqual(calls.map((c) => c.via), ['gemini', 'modal', 'backup']);
  delete process.env.GEMINI_API_KEY;
});

test('runner chat: v18 brain in the system prompt, sroute returned, loop guard still works', async () => {
  reset(); process.env.GEMINI_API_KEY = 'x';
  const u = 'u-gem-loop';
  const r1 = await invoke(runner, { query: { op: 'chat' }, body: { user: u, messages: [{ role: 'user', content: 'Explain BB84' }] } });
  assert.equal(r1.ok, true); assert.equal(r1.engine, 'gemini'); assert.ok(r1.sroute?.gate); assert.ok(r1.skills_triggered.includes('bb84'));
  assert.match(calls[0].msgs[0].content, /QAI2 v18 BRAIN/);
  // force the model to repeat itself: loop guard must break it
  const same = 'BB84 is a quantum key distribution protocol where Alice sends polarized photons in random bases to Bob.';
  llm._models.gemini = async () => ({ text: same, model: 'gemini-3.8-flash' });
  const r2 = await invoke(runner, { query: { op: 'chat' }, body: { user: u, messages: [{ role: 'user', content: 'Explain BB84' }, { role: 'assistant', content: same }, { role: 'user', content: 'Explain BB84' }] } });
  assert.equal(r2.loop_broken, true); assert.equal(r2.reply, llm.LOOP_BREAK);
  delete process.env.GEMINI_API_KEY;
});

test('sync: auth, push dedupes + tags source, pull since, skills round-trip', async () => {
  reset(); const u = 'u-sync-test';
  assert.equal((await invoke(sync, { method: 'GET', query: { user: u } })).code, 401);
  assert.equal((await invoke(sync, { method: 'GET', query: { user: u }, headers: { 'x-nexus-key': 'wrong' } })).code, 401);
  assert.equal((await invoke(sync, { method: 'GET', query: { user: u, key: 'test-api-key' } })).code, 200); // ?key=
  assert.equal((await invoke(sync, { method: 'GET', query: { user: u }, headers: { authorization: 'Bearer test-api-key' } })).code, 200);
  const t0 = new Date(Date.now() - 1000).toISOString();
  const p = await invoke(sync, { headers: K, body: { user: u, source: 'android', since: t0,
    memories: [{ client_id: 'a1', summary: 'User owns a Pixel 9 phone and uses NexusApp daily', topic: 'device', importance: 'high' }, { client_id: 'a2', summary: 'User owns a Pixel 9 phone and uses NexusApp every day' }, { client_id: 'bad', summary: 'my key is sk-abcdefghijklmnop1234' }],
    skills: [{ name: 'Surface Code', category: 'QUANTUM', triggerKeywords: ['surface code'], systemPromptInjection: 'Explain surface codes', proficiencyScore: 0.8 }] } });
  assert.equal(p.ok, true); assert.equal(p.pushed.memories.length, 2); assert.equal(p.pushed.memories[1].deduped, true);
  assert.equal(p.pushed.memories[0].id, p.pushed.memories[1].id); assert.equal(p.pushed.rejected.length, 1);
  assert.equal(p.pull.memories.length, 1); const m = p.pull.memories[0];
  assert.equal(m.source, 'android'); assert.ok(m.tags.includes('src:android')); assert.equal(m.client_ids.android, 'a2');
  assert.ok(p.pull.skills.some((s) => s.name === 'Surface Code' && s.source === 'android'));
  const later = await invoke(sync, { method: 'GET', query: { user: u, since: p.now }, headers: K });
  assert.equal(later.memories.length, 0); assert.equal(later.skills.length, 0);
  const all = await invoke(sync, { method: 'GET', query: { user: u }, headers: K });
  assert.equal(all.memories.length, 1); assert.ok(all.skills.length >= 5); // 4 defaults + pushed
  assert.equal((await invoke(sync, { headers: K, body: { user: 'X', memories: [] } })).code, 400);
});

test('chat source:"android" runs the full pipeline and recalls synced memories', async () => {
  reset(); process.env.GEMINI_API_KEY = 'x'; const u = 'u-android-1';
  assert.equal((await invoke(chat, { body: { source: 'android', user: u, messages: [{ role: 'user', content: 'hi' }] } })).code, 401);
  await invoke(sync, { headers: K, body: { user: u, source: 'android', memories: [{ summary: 'User owns a Pixel 9 phone', importance: 'high' }] } });
  const r = await invoke(chat, { headers: K, body: { source: 'android', user: u, messages: [{ role: 'user', content: 'What phone do I own?' }] } });
  assert.equal(r.code, 200); assert.equal(r.source, 'android'); assert.equal(r.engine, 'gemini'); assert.match(r.content, /Pixel 9/);
  assert.ok(r.recalled.some((s) => /Pixel 9/.test(s)));
  delete process.env.GEMINI_API_KEY;
});

async function rpc(url, msg, headers = {}) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(msg) });
  return { status: r.status, json: r.status === 200 ? await r.json() : null };
}

test('mcp streamable HTTP: auth, initialize, tools/list, tools/call (all 6 tools)', async () => {
  reset(); process.env.GEMINI_API_KEY = 'x';
  const { srv, url } = await serve({ '/api/mcp': mcpMod.default });
  try {
    assert.equal((await rpc(url + '/api/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })).status, 401);
    const init = await rpc(url + '/api/mcp?key=test-api-key', { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    assert.equal(init.json.result.protocolVersion, '2025-03-26'); assert.equal(init.json.result.serverInfo.name, 'nexus-qai2');
    assert.equal((await rpc(url + '/api/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, K)).status, 202);
    const list = await rpc(url + '/api/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' }, K);
    assert.deepEqual(list.json.result.tools.map((t) => t.name), ['nexus_chat', 'memory_save', 'memory_search', 'sync_pull', 'sync_push', 'feed_digest']);
    const call = async (name, args) => (await rpc(url + '/api/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } }, { authorization: 'Bearer test-api-key' })).json.result;
    const u = 'u-mcp-test';
    assert.equal((await call('memory_save', { user: u, summary: 'User likes Rydberg atom arrays', importance: 'high' })).isError, undefined);
    assert.match((await call('memory_search', { user: u, query: 'Rydberg' })).content[0].text, /Rydberg atom arrays/);
    const c = await call('nexus_chat', { user: u, prompt: 'hello' }); assert.match(c.content[0].text, /Reply from gemini/); assert.equal(JSON.parse(c.content[1].text).engine, 'gemini');
    assert.equal(JSON.parse((await call('sync_push', { user: u, source: 'android', memories: [{ summary: 'Phone sync works fine' }] })).content[0].text).pushed.memories.length, 1);
    assert.equal(JSON.parse((await call('sync_pull', { user: u })).content[0].text).memories.length >= 2, true);
    assert.ok(JSON.parse((await call('feed_digest', {})).content[0].text).feeds.length > 5);
    assert.equal((await call('memory_save', { user: 'BAD USER', summary: 'x' })).isError, true);
    const unk = await rpc(url + '/api/mcp', { jsonrpc: '2.0', id: 9, method: 'nope' }, K); assert.equal(unk.json.error.code, -32601);
  } finally { srv.close(); delete process.env.GEMINI_API_KEY; }
});

test('mcp legacy SSE: endpoint event, POST -> 202, responses arrive on the stream', async () => {
  reset();
  const { srv, url } = await serve({ '/api/mcp': mcpMod.default });
  const ac = new AbortController();
  try {
    const r = await fetch(url + '/api/mcp/sse?key=test-api-key', { headers: { accept: 'text/event-stream' }, signal: ac.signal });
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/event-stream/);
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    const nextEvent = async () => { for (;;) { const i = buf.indexOf('\n\n'); if (i >= 0) { const raw = buf.slice(0, i); buf = buf.slice(i + 2); if (raw.startsWith(':')) continue; const ev = /event: (.*)/.exec(raw)?.[1]; const data = /data: (.*)/.exec(raw)?.[1]; return { ev, data }; } const { value, done } = await reader.read(); if (done) throw new Error('stream ended'); buf += dec.decode(value, { stream: true }); } };
    const ep = await nextEvent(); assert.equal(ep.ev, 'endpoint'); assert.match(ep.data, /^\/api\/mcp\?sessionId=[0-9a-f-]{36}&key=test-api-key$/);
    const post = (m) => fetch(url + ep.data, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) });
    assert.equal((await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } })).status, 202);
    const m1 = JSON.parse((await nextEvent()).data); assert.equal(m1.id, 1); assert.equal(m1.result.protocolVersion, '2024-11-05');
    assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
    await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const m2 = JSON.parse((await nextEvent()).data); assert.equal(m2.id, 2); assert.equal(m2.result.tools.length, 6);
    // cross-instance path: response queued in the store while the stream is open elsewhere
    const sid = /sessionId=([^&]+)/.exec(ep.data)[1]; const fn = mcpMod._local.get(sid); mcpMod._local.delete(sid);
    await post({ jsonrpc: '2.0', id: 3, method: 'ping' });
    const m3 = JSON.parse((await nextEvent()).data); assert.equal(m3.id, 3); mcpMod._local.set(sid, fn);
    assert.equal((await fetch(url + '/api/mcp?sessionId=00000000-0000-0000-0000-000000000000&key=test-api-key', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' })).status, 404);
  } finally { ac.abort(); srv.closeAllConnections?.(); srv.close(); }
});

test('gemini: overloaded primary model is cooled down and skipped; key only in header; no temperature', async () => {
  const realFetch = globalThis.fetch; const seen = [];
  process.env.GEMINI_API_KEY = 'k-test-0123456789abcdefghij'; process.env.GEMINI_MODELS = 'm-primary,m-lite';
  globalThis.fetch = async (url, o) => { seen.push({ url: String(url), o }); const primary = String(url).includes('m-primary');
    return { ok: !primary, status: primary ? 503 : 200, statusText: '', json: async () => primary ? { error: { message: 'high demand' } } : { candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text: 'hello' }] } }] } }; };
  try {
    const r1 = await gem.generate([{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }]);
    assert.equal(r1.text, 'hello'); assert.equal(r1.model, 'm-lite'); assert.equal(seen.length, 2);
    assert.ok(!seen[0].url.includes('k-test-0123456789abcdefghij')); assert.equal(seen[0].o.headers['x-goog-api-key'], 'k-test-0123456789abcdefghij');
    const body = JSON.parse(seen[0].o.body); assert.equal(body.generationConfig.temperature, undefined); assert.ok(body.systemInstruction);
    seen.length = 0; await gem.generate([{ role: 'user', content: 'hi' }]);
    assert.equal(seen.length, 1); assert.ok(seen[0].url.includes('m-lite')); // primary skipped while cooling
  } finally { globalThis.fetch = realFetch; gem._cooldown.clear(); delete process.env.GEMINI_MODELS; delete process.env.GEMINI_API_KEY; }
});
