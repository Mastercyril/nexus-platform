// Offline tests for Modal QAI2 then Gemini, the v18 S-Route kernel, /api/sync and /api/mcp (both transports).
import test from 'node:test';
import assert from 'node:assert/strict';
delete process.env.BLOB_READ_WRITE_TOKEN; delete process.env.GEMINI_API_KEY; process.env.NEXUS_STORE = 'memory';
process.env.NEXUS_ADMIN_KEY = 'test-admin'; process.env.NEXUS_API_KEY = 'test-api-key';

const store = await import('../api/_lib/store.js');
const llm = await import('../api/_lib/llm.js');
const gem = await import('../api/_lib/gemini.js');
const sync = (await import('../api/sync.js')).default;
const chat = (await import('../api/chat.js')).default;
const memoryApi = (await import('../api/memory.js')).default;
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
  llm._models.gemini = async (m, o) => { if (geminiFails) { calls.push({ via: 'gemini', fail: true, o }); throw new Error('gemini failed: 503'); } return { text: await reply('gemini')(m, o), model: 'gemini-3.8-flash' }; };
  llm._models.qai2 = async (m, o) => { if (modalFails) { calls.push({ via: 'modal', fail: true, o }); throw new Error('QAI2 HTTP 503'); } return reply('modal')(m, o); };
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

test('llm: order is Modal QAI2 -> Gemini -> gpt-4o-mini; breaker only counts Modal', async () => {
  reset(); process.env.GEMINI_API_KEY = 'x';
  let r = await llm.complete([{ role: 'user', content: 'hi' }]);
  assert.equal(r.via, 'qai2'); assert.equal(r.engine, 'modal-ollama'); assert.equal(r.model, 'josephdougherty483/qai2');
  assert.deepEqual(calls.map((c) => c.via), ['modal']); assert.equal(calls[0].o.timeoutMs, 45000);
  assert.equal((await llm.breakerState()).fails || 0, 0);
  reset({ modalFails: true });
  r = await llm.complete([{ role: 'user', content: 'hi' }]);
  assert.equal(r.via, 'gemini'); assert.equal(r.engine, 'gemini'); assert.equal(r.model, 'gemini-3.8-flash');
  assert.deepEqual(calls.map((c) => c.via), ['modal', 'gemini']);
  assert.equal(calls[0].o.timeoutMs, 45000); assert.equal(calls[1].o.timeoutMs, 25000);
  assert.equal((await llm.breakerState()).fails, 1);
  reset({ geminiFails: true, modalFails: true });
  r = await llm.complete([{ role: 'user', content: 'hi' }]);
  assert.equal(r.via, 'backup'); assert.equal(r.engine, 'gateway'); assert.deepEqual(calls.map((c) => c.via), ['modal', 'gemini', 'backup']);
  assert.equal(calls[2].o.timeoutMs, 30000);
  // a Gemini failure never reaches the breaker when Modal answers
  reset({ geminiFails: true });
  r = await llm.complete([{ role: 'user', content: 'hi' }]);
  assert.equal(r.via, 'qai2'); assert.deepEqual(calls.map((c) => c.via), ['modal']);
  assert.equal((await llm.breakerState()).fails || 0, 0);
  // two Modal failures open the breaker; the next call skips Modal and uses Gemini
  reset({ modalFails: true });
  await llm.complete([{ role: 'user', content: 'a' }]); await llm.complete([{ role: 'user', content: 'b' }]);
  calls.length = 0;
  r = await llm.complete([{ role: 'user', content: 'c' }]);
  assert.equal(r.via, 'gemini'); assert.equal(r.engine, 'gemini'); assert.deepEqual(calls.map((c) => c.via), ['gemini']);
  assert.ok((await llm.breakerState()).open_until > Date.now());
  delete process.env.GEMINI_API_KEY;
});

test('runner chat: v18 brain in the system prompt, sroute returned, loop guard still works', async () => {
  reset(); process.env.GEMINI_API_KEY = 'x';
  const u = 'u-gem-loop';
  const r1 = await invoke(runner, { query: { op: 'chat' }, body: { user: u, messages: [{ role: 'user', content: 'Explain BB84' }] } });
  assert.equal(r1.ok, true); assert.equal(r1.via, 'qai2'); assert.equal(r1.engine, 'modal-ollama'); assert.ok(r1.sroute?.gate); assert.ok(r1.skills_triggered.includes('bb84'));
  assert.match(calls[0].msgs[0].content, /QAI2 v18 BRAIN/);
  // force the model to repeat itself: loop guard must break it
  const same = 'BB84 is a quantum key distribution protocol where Alice sends polarized photons in random bases to Bob.';
  llm._models.qai2 = async () => same;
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
  assert.equal(r.code, 200); assert.equal(r.source, 'android'); assert.equal(r.via, 'qai2'); assert.equal(r.engine, 'modal-ollama'); assert.match(r.content, /Pixel 9/);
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
    const c = await call('nexus_chat', { user: u, prompt: 'hello' }); assert.match(c.content[0].text, /Reply from modal/); assert.equal(JSON.parse(c.content[1].text).via, 'qai2'); assert.equal(JSON.parse(c.content[1].text).engine, 'modal-ollama');
    assert.equal(JSON.parse((await call('sync_push', { user: u, source: 'android', memories: [{ summary: 'Phone sync works fine' }] })).content[0].text).pushed.memories.length, 1);
    assert.equal(JSON.parse((await call('sync_pull', { user: u })).content[0].text).memories.length >= 2, true);
    assert.ok(JSON.parse((await call('feed_digest', {})).content[0].text).feeds.length > 5);
    assert.equal((await call('memory_save', { user: 'no', summary: 'x' })).isError, true); // too short to normalize into an id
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

test('gemini: default order is flash-lite, then 3.8-flash; GEMINI_MODELS overrides', async () => {
  const realFetch = globalThis.fetch;
  const seen = [];
  delete process.env.GEMINI_MODELS;
  gem._cooldown.clear();
  process.env.GEMINI_API_KEY = 'k-test-0123456789abcdefghij';
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    const lite = String(url).includes('gemini-3.5-flash-lite');
    return { ok: lite, status: lite ? 200 : 503, statusText: '', json: async () => lite ? { candidates: [{ content: { parts: [{ text: 'lite-ok' }] } }] } : { error: { message: 'timeout' } } };
  };
  try {
    assert.deepEqual(gem.MODELS(), ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
    const r = await gem.generate([{ role: 'user', content: 'hi' }]);
    assert.equal(r.text, 'lite-ok'); assert.equal(r.model, 'gemini-3.5-flash-lite');
    assert.equal(seen.length, 1); assert.match(seen[0], /models\/gemini-3\.5-flash-lite:/);
    process.env.GEMINI_MODELS = ' custom-a , custom-b ';
    assert.deepEqual(gem.MODELS(), ['custom-a', 'custom-b']);
  } finally { globalThis.fetch = realFetch; gem._cooldown.clear(); delete process.env.GEMINI_MODELS; delete process.env.GEMINI_API_KEY; }
});

test('user ids: Android underscores normalize; mcp user is optional and defaults to user-lead-joseph', async () => {
  reset(); process.env.GEMINI_API_KEY = 'x';
  try {
    for (const t of mcpMod.TOOLS) assert.equal((t.inputSchema.required || []).includes('user'), false, t.name + ' must not require user');

    const lead = 'user_lead_joseph';
    const leadNorm = 'user-lead-joseph';
    const uuidRaw = 'user_550E8400-E29B-41D4-A716-446655440000';
    const uuidNorm = 'user-550e8400-e29b-41d4-a716-446655440000';
    const pushed = await invoke(sync, { headers: K, body: { user: lead, source: 'android', memories: [{ summary: 'Lead joseph syncs from the Android app', importance: 'high' }] } });
    assert.equal(pushed.code, 200); assert.equal(pushed.pushed.memories.length, 1);
    const pulled = await invoke(sync, { method: 'GET', query: { user: leadNorm }, headers: K });
    assert.equal(pulled.memories.length, 1); assert.match(pulled.memories[0].summary, /Lead joseph/);
    const again = await invoke(sync, { method: 'GET', query: { user: '  USER_LEAD_JOSEPH  ' }, headers: K });
    assert.equal(again.memories[0].id, pulled.memories[0].id);
    const uuidPush = await invoke(sync, { headers: K, body: { user: uuidRaw, source: 'android', memories: [{ summary: 'UUID user keeps a lab notebook' }] } });
    assert.equal(uuidPush.code, 200);
    const uuidPull = await invoke(sync, { method: 'GET', query: { user: uuidNorm }, headers: K });
    assert.equal(uuidPull.memories.length, 1);
    const long = 'u_' + 'c'.repeat(80);
    const capped = long.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
    assert.equal(capped.length, 64);
    assert.equal((await invoke(sync, { headers: K, body: { user: long, memories: [{ summary: 'capped storage id' }] } })).code, 200);
    assert.equal((await invoke(sync, { method: 'GET', query: { user: capped }, headers: K })).memories.length, 1);
    assert.equal((await invoke(sync, { headers: K, body: { user: 'X', memories: [] } })).code, 400);

    const wrote = await invoke(memoryApi, { query: { action: 'write' }, body: { user: 'User_Mem_Alpha', summary: 'Alpha memory from a raw id' } });
    assert.equal(wrote.code, 201); assert.equal(wrote.item.user, 'user-mem-alpha');
    const listed = await invoke(memoryApi, { method: 'GET', query: { action: 'list', user: 'user-mem-alpha' } });
    assert.equal(listed.items.length, 1); assert.equal(listed.items[0].summary, 'Alpha memory from a raw id');
    const read = await invoke(memoryApi, { method: 'GET', query: { action: 'read', id: wrote.item.id, user: 'user_mem_alpha' } });
    assert.equal(read.code, 200); assert.equal(read.item.id, wrote.item.id);

    await invoke(sync, { headers: K, body: { user: 'user-pixel-owner', source: 'android', memories: [{ summary: 'User owns a Pixel 9 phone', importance: 'high' }] } });
    const android = await invoke(chat, { headers: K, body: { source: 'android', user: 'user_pixel_owner', messages: [{ role: 'user', content: 'What phone do I own?' }] } });
    assert.equal(android.code, 200); assert.match(android.content, /Pixel 9/);

    const chatRaw = await invoke(runner, { query: { op: 'chat' }, body: { user: 'user_runner_joe', messages: [{ role: 'user', content: 'Hello from the runner' }] } });
    assert.equal(chatRaw.ok, true);
    const fb = await invoke(runner, { query: { op: 'feedback' }, body: { user: 'user-runner-joe', rating: 1 } });
    assert.equal(fb.ok, true);
    const onboard = await invoke(runner, { query: { op: 'onboard' }, body: { user: 'User_Onboard_Joe', consent: true, answers: { name: 'Joe' } } });
    assert.equal(onboard.code, 201);
    assert.equal((await store.listRecords('profile', { user: 'user-onboard-joe', limit: 5 })).length, 1);
    assert.equal((await invoke(runner, { query: { op: 'chat' }, body: { user: 'x', messages: [{ role: 'user', content: 'hi' }] } })).code, 400);

    const savedDefault = JSON.parse((await mcpMod.callTool('memory_save', { summary: 'saved with no user' })).content[0].text);
    assert.ok(savedDefault.saved.id);
    const searched = JSON.parse((await mcpMod.callTool('memory_search', { query: 'saved with no user' })).content[0].text);
    assert.ok(searched.items.some((m) => m.summary === 'saved with no user'));
    await mcpMod.callTool('memory_save', { user: lead, summary: 'keeps the lab keycard in the blue drawer' });
    const leadHit = JSON.parse((await mcpMod.callTool('memory_search', { user: leadNorm, query: 'keycard drawer' })).content[0].text);
    assert.ok(leadHit.items.some((m) => m.summary === 'keeps the lab keycard in the blue drawer'));
    await mcpMod.callTool('memory_save', { user: 'user_other_device', summary: 'other device only' });
    const other = JSON.parse((await mcpMod.callTool('sync_pull', { user: 'user-other-device' })).content[0].text);
    assert.ok(other.memories.some((m) => m.summary === 'other device only'));
    const defPull = JSON.parse((await mcpMod.callTool('sync_pull', {})).content[0].text);
    assert.equal(defPull.memories.some((m) => m.summary === 'other device only'), false);
    await mcpMod.callTool('memory_save', { user: 'BAD USER', summary: 'spaced name uses default' });
    const spaced = JSON.parse((await mcpMod.callTool('memory_search', { query: 'spaced name' })).content[0].text);
    assert.ok(spaced.items.some((m) => m.summary === 'spaced name uses default'));
    await mcpMod.callTool('sync_push', { user: 'z'.repeat(65), memories: [{ summary: 'too long for an id' }] });
    const onDefault = JSON.parse((await mcpMod.callTool('memory_search', { query: 'too long for an id' })).content[0].text);
    assert.ok(onDefault.items.some((m) => m.summary === 'too long for an id'));
    const truncated = JSON.parse((await mcpMod.callTool('sync_pull', { user: 'z'.repeat(64) })).content[0].text);
    assert.equal(truncated.memories.some((m) => m.summary === 'too long for an id'), false);
    await assert.rejects(() => mcpMod.callTool('memory_save', { user: 'no', summary: 'x' }), /3-64/);
    const greeted = await mcpMod.callTool('nexus_chat', { prompt: 'hello there' });
    assert.match(greeted.content[0].text, /Reply from modal/);
  } finally { delete process.env.GEMINI_API_KEY; }
});
