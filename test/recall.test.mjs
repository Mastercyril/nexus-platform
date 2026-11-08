// Recall-on-need (QGenesis LAM-Router) + WordPress memory backup. Offline: in-memory store, mocked models + WP.
import test from 'node:test';
import assert from 'node:assert/strict';
delete process.env.BLOB_READ_WRITE_TOKEN; delete process.env.GEMINI_API_KEY; delete process.env.NEXUS_API_KEY;
delete process.env.WPCOM_TOKEN; delete process.env.WPCOM_USER; delete process.env.WPCOM_APP_PASSWORD;
process.env.NEXUS_STORE = 'memory'; process.env.NEXUS_ADMIN_KEY = 'test-admin';

const store = await import('../api/_lib/store.js');
const llm = await import('../api/_lib/llm.js');
const memory = await import('../api/_lib/memory.js');
const runner = (await import('../api/runner.js')).default;

const calls = [];
llm._models.qai2 = async (msgs, o) => { calls.push({ msgs, o }); return o.json ? JSON.stringify({ memories: [] }) : 'ok reply ' + Math.random().toString(36).slice(2); };
llm._models.backup = llm._models.qai2;
const call = (op, b) => new Promise((resolve) => {
  const res = { code: 200, setHeader() {}, status(c) { this.code = c; return this; }, json(j) { resolve({ code: this.code, ...j }); return this; }, end() { resolve({ code: this.code }); } };
  runner({ method: 'POST', query: { op }, headers: {}, body: b }, res);
});
const lastSystem = () => calls.filter((c) => !c.o.json).at(-1).msgs[0].content;
const iso = (d) => new Date(Date.now() - d * 864e5).toISOString();
const ITEMS = [
  { id: 'p1', kind: 'profile', topic: 'user profile', summary: 'Goes by Joseph. Builds quantum AI at 13th Chamber.', importance: 'high', ts: iso(1) },
  { id: 'c1', kind: 'project', topic: 'Google Colab recall', summary: 'Colab notebooks hold the QAI2 training runs and experiment logs.', importance: 'high', tags: ['Google Colab', 'notebooks'], ts: iso(2) },
  { id: 't1', kind: 'fact', topic: 'Tavus integration constraint', summary: 'Tavus requires a public OpenAI-compatible endpoint.', importance: 'critical', tags: ['Tavus'], ts: iso(1) },
  { id: 'd1', kind: 'preference', topic: 'pets', summary: 'User has a dog named Rex.', importance: 'medium', ts: iso(3) },
];

test('gate: zero-overlap query does not inject unrelated high-importance memories (profile stays)', () => {
  const r = memory.recallMemories(ITEMS, 'Write a haiku about the ocean at night');
  assert.deepEqual(r.items.map((m) => m.id), ['p1']);
  assert.equal(r.gate.pulled, false); assert.deepEqual(r.gate.reasons, []);
  assert.equal(memory.needsRecall('Write a haiku about the ocean at night', ITEMS).pull, false);
});

test('gate: QGenesis topic trigger injects only the matching memory (training -> Colab)', () => {
  const r = memory.recallMemories(ITEMS, 'my training run keeps crashing, any ideas?');
  const ids = r.items.map((m) => m.id);
  assert.ok(ids.includes('c1')); assert.ok(!ids.includes('t1')); assert.ok(!ids.includes('d1'));
  assert.ok(r.gate.triggers.includes('Google Colab')); assert.equal(r.why.c1, 'topic');
});

test('gate: keyword overlap and explicit recall intent pull memories', () => {
  assert.ok(memory.recallMemories(ITEMS, "What is my dog's name?").items.some((m) => m.id === 'd1'));
  const all = memory.recallMemories(ITEMS, 'What do you remember about me?');
  assert.ok(all.gate.intent); assert.ok(all.items.length >= 3);
  assert.ok(memory.recallMemories(ITEMS, 'hook the avatar up to tavus').items.some((m) => m.id === 't1'));
});

test('gate off (search) and empty query keep the old ranking', () => {
  assert.equal(memory.rankMemories(ITEMS, 'ocean haiku', 6, { gate: false }).length, 4);
  assert.equal(memory.rankMemories(ITEMS, '', 6).length, 4);
});

test('recallRules: page state overrides merge with QGenesis defaults', () => {
  const r = memory.recallRules({ recall_rules: { candidates: 40, top_k: 6 }, topic_priorities: ['QGenesis'] });
  assert.equal(r.candidates, memory.RECALL_DEFAULTS.candidates); assert.equal(r.top_k, 6);
  assert.deepEqual(r.topic_priorities, ['QGenesis']); assert.ok(r.triggers.length >= 5);
});

test('runner: unrelated turn keeps memories out of the prompt; topic turn pulls them', async () => {
  store._memoryBackend._reset(); llm._resetBreaker(); calls.length = 0;
  const u = 'u-recall-1';
  await memory.writeMemory(u, { kind: 'project', topic: 'Google Colab recall', summary: 'Colab notebooks hold the QAI2 training runs.', importance: 'critical', tags: ['Google Colab'] });
  const a = await call('chat', { user: u, messages: [{ role: 'user', content: 'Write a haiku about the ocean at night' }] });
  assert.equal(a.ok, true); assert.equal(a.recall.pulled, false); assert.deepEqual(a.recalled, []);
  assert.doesNotMatch(lastSystem(), /Colab notebooks/);
  const b = await call('chat', { user: u, messages: [{ role: 'user', content: 'Can you check my notebook experiment results?' }] });
  assert.equal(b.recall.pulled, true); assert.ok(b.recall.triggers.includes('Google Colab'));
  assert.match(lastSystem(), /Colab notebooks hold the QAI2 training runs/);
});

test('runner: Modal down -> the prompt tells QAI2 to self-identify it is on a backup engine', async () => {
  store._memoryBackend._reset(); llm._resetBreaker(); calls.length = 0;
  await store.kvUpdate('breaker', () => ({ fails: 3, open_until: Date.now() + 60e3, last_error: 'QAI2 HTTP 303' }), {});
  const r = await call('chat', { user: 'u-recall-2', messages: [{ role: 'user', content: 'are you ok?' }] });
  assert.equal(r.engine_status, 'modal-down'); assert.match(lastSystem(), /ENGINE STATUS: the primary QAI2 engine on Modal is currently DOWN/);
  llm._resetBreaker();
});

test('backup: new memories mirror to WordPress; empty Blob restores from WordPress; cycle pushes pending', async () => {
  store._memoryBackend._reset(); llm._resetBreaker();
  const wpPosts = []; const orig = { ...memory._backup };
  Object.assign(memory._backup, {
    configured: () => true,
    // page-based contract: create() returns the WordPress page id for the user's memory page
    create: async (rec, user) => { const id = 9000; wpPosts.push({ id, ...rec, user }); return id; },
    list: async (user, limit) => wpPosts.filter((p) => p.user === user).slice().reverse().slice(0, limit),
  });
  try {
    const m = await memory.writeMemory('u-bk-1', { topic: 'QSAM', summary: 'User designed QSAM memory for QGenesis.', importance: 'high', tags: ['QGenesis'] });
    assert.equal(m.wp_id, 9000); assert.equal(wpPosts[0].nexus_id, m.id); assert.equal(wpPosts[0].user, 'u-bk-1');
    const stored = (await store.listRecords('memory', { user: 'u-bk-1' }))[0]; assert.equal(stored.wp_id, 9000);
    // Blob lost the file -> recall pulls from WordPress and restores it
    await store._memoryBackend.del('nexus/rec/memory/u-bk-1.json');
    const back = await memory.loadMemories('u-bk-1', 50);
    assert.equal(back.length, 1); assert.equal(back[0].id, m.id); assert.ok(back[0].from_backup);
    const restored = await store.listRecords('memory', { user: 'u-bk-1' }); assert.equal(restored[0].restored_from, 'wordpress');
    // pending (written while WP was down) -> pushed by the cycle step
    memory._backup.configured = () => false; await memory.writeMemory('u-bk-2', { summary: 'User prefers Modal QAI2 first.', importance: 'medium' }); memory._backup.configured = () => true;
    const out = await memory.backupPending(['u-bk-2']); assert.equal(out.pushed, 1); assert.equal(out.pending, 0);
  } finally { Object.assign(memory._backup, orig); }
  assert.match(String((await memory.backupPending(['x'])).skipped), /not configured/);
});
