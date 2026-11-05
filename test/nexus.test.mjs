// Offline tests: in-memory store + mocked models. Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
delete process.env.BLOB_READ_WRITE_TOKEN; delete process.env.GEMINI_API_KEY; delete process.env.NEXUS_API_KEY; process.env.NEXUS_STORE = 'memory';
process.env.NEXUS_ADMIN_KEY = 'test-admin'; process.env.LOG_EVERY_TURN = 'true';

const store = await import('../api/_lib/store.js');
const llm = await import('../api/_lib/llm.js');
const anti = await import('../api/_lib/antiloop.js');
const memory = await import('../api/_lib/memory.js');
const learn = await import('../api/_lib/learn.js');
const bench = await import('../api/_lib/bench.js');
const runnerMod = await import('../api/runner.js');
const runner = runnerMod.default;

let script = []; const calls = [];
function mock({ qai2Fails = false } = {}) {
  llm._models.qai2 = async (msgs, o) => { calls.push({ via: 'qai2', msgs, o }); if (qai2Fails) throw new Error('QAI2 HTTP 503'); return next(msgs, o); };
  llm._models.backup = async (msgs, o) => { calls.push({ via: 'backup', msgs, o }); return next(msgs, o); };
}
function next(msgs, o) {
  const sys = msgs[0]?.content || '';
  if (o.json && /Extract durable memories/.test(sys)) {
    const u = msgs[1].content;
    if (/My name is Joseph/i.test(u)) return JSON.stringify({ memories: [{ kind: 'fact', topic: 'identity', summary: "User's name is Joseph and he builds quantum AI.", importance: 'high', tags: ['name'] }] });
    return JSON.stringify({ memories: [] });
  }
  if (o.json && /Evolution Design/.test(sys)) return JSON.stringify({ type: 'knowledge_expansion', description: 'learned about Joseph', learned: ['x'], proposed_identity_additions: ['a1', 'a2', 'a3', 'a4'], fitness_delta: 0.2 });
  if (o.json && /Quantum AI Layout/.test(sys)) return JSON.stringify({ findings: [], modules: [] });
  if (script.length) return script.shift();
  return 'Default reply ' + Math.random().toString(36).slice(2) + ' about ' + (msgs.at(-1)?.content || '').slice(0, 40);
}
function call(op, b = {}, { method = 'POST', admin = false, query = {} } = {}) {
  return new Promise((resolve) => {
    const req = { method, query: { op, ...query }, headers: admin ? { 'x-nexus-key': 'test-admin' } : {}, body: b };
    const res = { code: 200, h: {}, setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(j) { resolve({ code: this.code, ...j }); return this; }, end() { resolve({ code: this.code }); } };
    runner(req, res);
  });
}
const reset = () => { store._memoryBackend._reset(); llm._resetBreaker(); script = []; calls.length = 0; mock(); };

test('antiloop: near-duplicate + degenerate detection', () => {
  const a = 'Quantum entanglement links two particles so that measuring one instantly tells you about the other, no matter the distance.';
  assert.ok(anti.nearDuplicate(a + ' Indeed.', [a]).dup);
  assert.ok(!anti.nearDuplicate('Superconducting qubits use Josephson junctions cooled near absolute zero.', [a]).dup);
  const loop = 'Intro text here. ' + 'I am Nexus and I will help you now. '.repeat(10);
  const c = anti.cutDegenerate(loop); assert.ok(c.cut); assert.ok(c.text.length < loop.length / 2);
  assert.ok(!anti.cutDegenerate('Heading\n' + '='.repeat(80) + '\nBody text that is fine and normal.').cut);
});

test('llm: penalties + token caps passed to QAI2 and backup; regenerate once on near-dup', async () => {
  reset();
  const prev = 'Entanglement is a correlation between particles that persists regardless of distance between them.';
  script = [prev, 'A fresh angle: entanglement is used in teleportation protocols and QKD.'];
  const r = await llm.complete([{ role: 'user', content: 'What is entanglement?' }], { avoid: [prev] });
  assert.equal(r.regenerated, true); assert.match(r.text, /fresh angle/);
  const [c1, c2] = calls;
  assert.ok(c1.o.maxTokens <= anti.CAPS.chat_max_tokens); assert.ok(c2.o.temperature > c1.o.temperature);
  assert.ok(c2.msgs.some((m) => m.role === 'system' && /LOOP GUARD|Do NOT repeat|do not repeat/i.test(m.content)));
  // only ONE regeneration even if the second is still similar
  calls.length = 0; script = [prev, prev];
  const r2 = await llm.complete([{ role: 'user', content: 'again' }], { avoid: [prev] });
  assert.equal(calls.length, 2); assert.equal(r2.loop_broken, true); assert.equal(r2.text, llm.LOOP_BREAK); assert.ok(anti.similarity(r2.text, prev) < 0.6);
});

test('llm: path-search answer is replaced with the helper schedule', async () => {
  reset();
  script = ['Start at box 5 then 6, 7, 3, 2. That is 10 days.'];
  const r = await llm.complete([{ role: 'user', content: 'A key is hidden in one of 7 boxes in a row. Each night it must move to an adjacent box. Each day you may open one box. How many days guarantee a catch?' }]);
  assert.equal(r.via, 'qai2');
  assert.equal(r.engine, 'modal-ollama');
  assert.equal(r.schedule_enforced, true);
  assert.match(r.text, /Search schedule: 2, 3, 4, 5, 6, 6, 5, 4, 3, 2 \(10 days\)/);
  assert.doesNotMatch(r.text, /box 5/);
});

test('llm: circuit breaker opens on Modal failures and skips QAI2', async () => {
  reset(); mock({ qai2Fails: true });
  await llm.complete([{ role: 'user', content: 'a' }]); await llm.complete([{ role: 'user', content: 'b' }]);
  calls.length = 0;
  const r = await llm.complete([{ role: 'user', content: 'c' }]);
  assert.equal(r.via, 'backup'); assert.ok(!calls.some((c) => c.via === 'qai2'), 'QAI2 skipped while open');
  assert.ok((await llm.breakerState()).open_until > Date.now());
});

test('memory: dedupe reinforces instead of duplicating; decay + deprecation', async () => {
  reset();
  const a = await memory.writeMemory('joe-1', { summary: "User's name is Joseph and he builds quantum AI.", importance: 'medium' });
  const b = await memory.writeMemory('joe-1', { summary: "User's name is Joseph and he builds quantum AI", importance: 'high' });
  assert.equal(b.deduped, true); assert.equal(b.id, a.id); assert.ok(b.strength > a.strength); assert.equal(b.importance, 'high');
  assert.equal((await store.listRecords('memory', { user: 'joe-1', limit: 50 })).length, 1);
  const old = { importance: 'low', strength: 0.35, ts: new Date(Date.now() - 30 * 864e5).toISOString() };
  assert.ok(memory.effectiveStrength(old) < memory.DEPRECATE_BELOW);
  await store.updateRecords('memory', 'joe-1', (arr) => [...arr, { id: 'mem-old', kind: 'memory', summary: 'stale thing', ...old }]);
  assert.equal(await memory.deprecateWeak('joe-1'), 1);
  assert.equal((await store.listRecords('memory', { user: 'joe-1', limit: 50 })).length, 1);
  const s = await memory.reinforce('joe-1', [a.id], 0.1); assert.ok(s[a.id] > b.strength - 0.01);
});

test('learning: weights move with feedback and are bounded', () => {
  let w = {}; for (let i = 0; i < 50; i++) w = learn.applyWeight(w, 'codex', 1); assert.equal(w.codex, learn.W_MAX);
  for (let i = 0; i < 50; i++) w = learn.applyWeight(w, 'codex', -1); assert.equal(w.codex, learn.W_MIN);
  assert.deepEqual(learn.implicitReward('thanks, that is perfect').signals, ['positive_followup']);
  assert.ok(learn.implicitReward('what is a qubit?', ['what is a qubit?']).signals.includes('repeat_question'));
});

test('runner e2e (offline): onboarding memory, recall, repeat-question learning, loop guard, feedback', async () => {
  reset();
  const u = 'u-test-joe';
  const r1 = await call('chat', { user: u, messages: [{ role: 'user', content: 'My name is Joseph, I build quantum AI' }] });
  assert.equal(r1.ok, true); assert.equal(r1.memories.length, 1);
  const r2 = await call('chat', { user: u, messages: [{ role: 'user', content: 'What do you remember about me?' }] });
  assert.ok(r2.recalled.some((s) => /Joseph/.test(s)), 'recall in later message');
  const sys = calls.filter((c) => !c.o.json).at(-1).msgs[0].content; assert.match(sys, /Joseph/);
  // deliberate repeat: model returns the same text as last time -> regenerated
  script = [r2.reply, 'Here is something new instead of repeating myself.'];
  const r3 = await call('chat', { user: u, messages: [{ role: 'user', content: 'What do you remember about me?' }] });
  assert.equal(r3.regenerated, true); assert.ok(r3.learned.signals.includes('repeat_question'));
  assert.ok(r3.learned.weight < 1, 'repeat question lowered the weight of the mind that answered');
  const fb = await call('feedback', { user: u, rating: 1 });
  assert.equal(fb.ok, true); assert.ok(fb.learned.weight > r3.learned.weight - 0.2);
  const mem = (await store.listRecords('memory', { user: u, limit: 5 }))[0];
  assert.ok(mem.recall_count >= 1, 'recalled memory reinforced');
});

test('runner: admin guard, lock idempotency, evolve once + codex cap, no evolve chain, bench, export', async () => {
  reset();
  assert.equal((await call('cycle', {}, { method: 'GET' })).code, 401);
  assert.equal((await call(null, {}, { method: 'GET', query: { export: '1' } })).code, 401);
  assert.equal((await call('state', {}, { method: 'GET' })).code, 401);
  // lock held -> skipped
  await store.acquireLock('cycle', 60000, 'other-run');
  const sk = await call('cycle', {}, { method: 'GET', admin: true }); assert.match(sk.skipped, /lock/);
  await store.releaseLock('cycle', 'other-run');
  await memory.writeMemory('u-a1', { summary: 'User likes Grover search experiments', importance: 'high' });
  const c1 = await call('command', { cmd: 'evolve' }, { admin: true });
  assert.equal(c1.steps.evolve.generation, 2); assert.equal(c1.steps.evolve.codex_pending_added, 2, 'codex additions capped at 2/run');
  const c2 = await call('command', { cmd: 'evolve' }, { admin: true });
  assert.equal(c2.steps.evolve, 'idle', 'no new inputs -> no evolve->evolve chain');
  const d = await call('command', { cmd: 'dream', force: true }, { admin: true }); assert.ok(d.steps.dreams.record);
  const v = await call('command', { cmd: 'vitals' }, { admin: true }); assert.equal(v.steps.vitals, 'ok');
  const bn = await call('command', { cmd: 'bench' }, { admin: true });
  assert.equal(bn.steps.bench.results.length, 5); assert.ok(bn.steps.bench.results.every((r) => typeof r.ms === 'number'));
  const ex = await call(null, {}, { method: 'GET', admin: true, query: { export: '1' } });
  assert.equal(ex.ok, true); assert.ok(ex.pages['nexus-evolution'].generation >= 2); assert.ok(ex.records.memory['u-a1']);
});

test('runner: failing step backs off exponentially', async () => {
  reset();
  llm._models.qai2 = async () => { throw new Error('down'); }; llm._models.backup = async () => { throw new Error('down'); };
  await memory.writeMemory('u-b1', { summary: 'Something new to evolve from', importance: 'high' });
  const r = await call('command', { cmd: 'evolve' }, { admin: true }); assert.ok(r.steps.evolve.error);
  const r2 = await call('command', { cmd: 'evolve' }, { admin: true }); assert.match(r2.steps.evolve.skipped, /backoff/);
  const ctl = (await store.getPage('nexus-control')).state; assert.equal(ctl.backoff.evolve.fails, 1);
});

test('bench scorer matches the notebook rules', () => {
  assert.equal(bench.basicScore('Error: boom', 'quantum_algorithms'), 0);
  assert.equal(bench.basicScore('short', 'quantum_algorithms'), 1);
  const s = bench.basicScore("Shor's algorithm factors integers; Grover gives a quadratic (sqrt) speedup. ".repeat(4), 'quantum_algorithms');
  assert.ok(s > 7 && s <= 10);
  assert.equal(bench.BENCHMARK_PROMPTS.length, 5);
});

test('memory: paraphrased / extended facts merge into one record', async () => {
  const mem = await import('../api/_lib/memory.js');
  assert.ok(mem.isSameMemory('Joseph builds quantum AI.', 'Joseph builds quantum AI and explores integration of quantum principles into AI.'));
  assert.ok(mem.isSameMemory('Joseph builds quantum AI and focuses on integrating quantum principles into AI.', 'Joseph builds quantum AI and explores integration of quantum principles into AI.'));
  assert.ok(!mem.isSameMemory("User's name is Joseph.", 'Joseph builds quantum AI.'));
});
