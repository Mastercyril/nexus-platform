// Per-person WordPress markdown notebooks: identity, pull-on-need, API shapes the hosted page calls.
import test from 'node:test';
import assert from 'node:assert/strict';
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.GEMINI_API_KEY;
delete process.env.WPCOM_TOKEN;
delete process.env.WPCOM_USER;
delete process.env.WPCOM_APP_PASSWORD;
process.env.NEXUS_STORE = 'memory';
process.env.NEXUS_API_KEY = 'owner-test-key';
process.env.NEXUS_ADMIN_KEY = 'test-admin';

const store = await import('../api/_lib/store.js');
const llm = await import('../api/_lib/llm.js');
const notebook = await import('../api/_lib/notebook.js');
const memoryApi = (await import('../api/memory.js')).default;
const runner = (await import('../api/runner.js')).default;

const calls = [];
llm._models.qai2 = async (msgs, o) => { calls.push({ msgs, o }); return o.json ? JSON.stringify({ memories: [] }) : 'Noted.'; };
llm._models.backup = llm._models.qai2;

function invoke(handler, { method = 'GET', query = {}, body = {}, headers = {} } = {}) {
  return new Promise((resolve) => {
    const headersOut = {};
    const res = {
      code: 200,
      setHeader(k, v) { headersOut[String(k).toLowerCase()] = v; },
      status(c) { this.code = c; return this; },
      json(j) { resolve({ code: this.code, headers: headersOut, ...j }); return this; },
      end() { resolve({ code: this.code, headers: headersOut }); },
    };
    handler({ method, query, headers, body }, res);
  });
}
const system = () => calls.filter((c) => !c.o.json).at(-1).msgs[0].content;

test('identity phrases map any name and ignore ordinary sentences', () => {
  assert.equal(notebook.detectIdentity("I'm Kris").name, 'Kris');
  assert.equal(notebook.detectIdentity('remember me, it\'s Bob').name, 'Bob');
  assert.equal(notebook.detectIdentity('remember me, I’m Kris').name, 'Kris');
  assert.equal(notebook.detectIdentity('my name is Maria').name, 'Maria');
  assert.equal(notebook.detectIdentity('this is Dev').name, 'Dev');
  assert.equal(notebook.detectIdentity('I am Maria, working on Indus sign sequences').name, 'Maria');
  assert.equal(notebook.detectIdentity("I'm going to the store"), null);
  assert.equal(notebook.detectIdentity("I'm interested in quantum"), null);
  assert.equal(notebook.detectIdentity('this is the plan'), null);
  assert.equal(notebook.detectIdentity('hello there'), null);
});

test('markdown round-trips through the WordPress preformatted wrapper', () => {
  const md = notebook.renderNotebook('Kris', [
    { ts: '2026-11-09T00:00:00.000Z', kind: 'preference', topic: 'interests', importance: 'medium', summary: 'likes aspirin binding circuits' },
  ], [{ ts: '2026-11-09T00:01:00.000Z', summary: 'User: hi Nexus: hello' }]);
  const back = notebook.parseNotebook(notebook.extractMarkdown(notebook.wrapMarkdown(md)), 'Kris');
  assert.equal(back.name, 'Kris');
  assert.equal(back.memories[0].summary, 'likes aspirin binding circuits');
  assert.equal(back.memories[0].topic, 'interests');
  assert.equal(back.turns.length, 1);
  assert.match(back.markdown, /^# Nexus Memory: Kris/);
});

test('blob 403 is classified and is not a successful health check', () => {
  assert.equal(store.isBlobDenied({ status: 403, message: 'suspended' }), true);
  assert.equal(store.isBlobDenied(new Error('Vercel Blob: Access denied, store suspended, limits exceeded')), true);
  assert.equal(store.isBlobDenied(new Error('not found')), false);
});

test('memory API: status, person write, owner directory, and CORS', async () => {
  notebook._reset();
  const origin = 'https://13thchamber-memory.puter.site';
  const status = await invoke(memoryApi, { query: { action: 'status' }, headers: { origin } });
  assert.equal(status.memory_protocol, 1);
  assert.equal(status.ok, false);
  assert.equal(status.wordpress.configured, false);
  assert.equal(status.backend, 'none');
  assert.equal(status.blob.role, 'fallback');
  assert.equal(status.headers['access-control-allow-origin'], origin);

  const wpOrigin = await invoke(memoryApi, { query: { action: 'status' }, headers: { origin: 'https://13thchamberinc.wordpress.com' } });
  assert.equal(wpOrigin.headers['access-control-allow-origin'], 'https://13thchamberinc.wordpress.com');

  const wrote = await invoke(memoryApi, {
    method: 'POST', query: { action: 'write' }, headers: { origin },
    body: { user: 'u-browser-1', person: 'Kris', summary: 'likes aspirin binding circuits', kind: 'preference', topic: 'interests', importance: 'medium', source: 'memory-web' },
  });
  assert.equal(wrote.code, 201);
  assert.equal(wrote.ok, true);
  assert.equal(wrote.person.name, 'Kris');
  assert.equal(wrote.person.slug, 'nexus-person-kris');
  assert.match(wrote.person.markdown, /# Nexus Memory: Kris/);
  assert.match(wrote.person.markdown, /likes aspirin binding circuits/);
  assert.equal(wrote.person.memories.length, 1);

  await invoke(memoryApi, {
    method: 'POST', query: { action: 'write' },
    body: { user: 'u-browser-2', person: 'maria', summary: 'working on Indus sign sequences', kind: 'project', topic: 'indus', importance: 'high' },
  });

  const kris = await invoke(memoryApi, { query: { action: 'person', person: 'Kris' }, headers: { origin } });
  assert.equal(kris.code, 200);
  assert.equal(kris.person.name, 'Kris');
  assert.equal(kris.person.memories.length, 1);
  assert.equal(kris.person.turns.length, 0);
  assert.match(kris.person.link, /^https:\/\/13thchamberinc\.wordpress\.com\/\?page_id=\d+$/);
  assert.doesNotMatch(kris.person.markdown, /Indus/);

  const locked = await invoke(memoryApi, { query: { action: 'people' }, headers: { origin } });
  assert.equal(locked.code, 401);
  const people = await invoke(memoryApi, { query: { action: 'people' }, headers: { origin, 'x-nexus-key': 'owner-test-key' } });
  assert.equal(people.code, 200);
  assert.deepEqual(people.people.map((p) => p.name).sort(), ['Kris', 'Maria']);
  assert.ok(people.people.every((p) => p.slug.startsWith('nexus-person-')));

  const legacy = await invoke(memoryApi, { method: 'POST', query: { action: 'write' }, body: { user: 'User_Mem_Alpha', summary: 'Alpha memory from a raw id' } });
  assert.equal(legacy.code, 201);
  assert.equal(legacy.item.user, 'user-mem-alpha');
  const listed = await invoke(memoryApi, { query: { action: 'list', user: 'user-mem-alpha' } });
  assert.equal(listed.items[0].summary, 'Alpha memory from a raw id');
});

test('chat recalls only the identified person, and a later unrelated turn does not dump the notebook', async () => {
  notebook._reset();
  store._memoryBackend._reset();
  llm._resetBreaker();
  calls.length = 0;
  await invoke(memoryApi, { method: 'POST', query: { action: 'write' }, body: { person: 'Kris', summary: 'likes aspirin binding circuits', kind: 'preference', topic: 'interests', importance: 'medium' } });
  await invoke(memoryApi, { method: 'POST', query: { action: 'write' }, body: { person: 'Maria', summary: 'working on Indus sign sequences', kind: 'project', topic: 'indus', importance: 'high' } });

  const kris = await invoke(runner, { method: 'POST', query: { op: 'chat' }, body: { user: 'u-fresh-kris', source: 'memory-web', messages: [{ role: 'user', content: "remember me, I'm Kris" }] } });
  assert.equal(kris.ok, true);
  assert.equal(kris.memory_protocol, 1);
  assert.equal(kris.identity.name, 'Kris');
  assert.equal(kris.identity.explicit, true);
  assert.equal(kris.history_error, undefined);
  assert.match(kris.reply, /aspirin binding circuits/);
  assert.doesNotMatch(kris.reply, /Indus/);
  assert.ok(kris.recalled.some((s) => /aspirin binding circuits/.test(s)));
  assert.ok(!kris.recalled.some((s) => /Indus/.test(s)));
  assert.match(system(), /likes aspirin binding circuits/);
  assert.doesNotMatch(system(), /Indus sign sequences/);

  const quiet = await invoke(runner, { method: 'POST', query: { op: 'chat' }, body: { user: 'u-fresh-kris', source: 'memory-web', messages: [{ role: 'user', content: 'Write a haiku about the ocean at night' }] } });
  assert.equal(quiet.identity.name, 'Kris');
  assert.equal(quiet.identity.explicit, false);
  assert.equal(quiet.recall.notebook, 0);
  assert.doesNotMatch(system(), /aspirin binding circuits/);

  const topic = await invoke(runner, { method: 'POST', query: { op: 'chat' }, body: { user: 'u-fresh-kris', source: 'memory-web', messages: [{ role: 'user', content: 'what about aspirin binding?' }] } });
  assert.match(system(), /aspirin binding circuits/);
  assert.doesNotMatch(system(), /Indus sign sequences/);

  const maria = await invoke(runner, { method: 'POST', query: { op: 'chat' }, body: { user: 'u-fresh-maria', source: 'memory-web', messages: [{ role: 'user', content: "I'm Maria" }] } });
  assert.equal(maria.identity.name, 'Maria');
  assert.match(maria.reply, /Indus sign sequences/);
  assert.doesNotMatch(maria.reply, /aspirin/);
  assert.ok(maria.recalled.some((s) => /Indus sign sequences/.test(s)));
  assert.ok(!maria.recalled.some((s) => /aspirin/.test(s)));
  assert.match(system(), /working on Indus sign sequences/);
  assert.doesNotMatch(system(), /aspirin binding circuits/);

  const book = await invoke(memoryApi, { query: { action: 'person', person: 'Kris' } });
  assert.ok(book.person.turns.length >= 1);
  assert.match(book.person.markdown, /## Turns/);
  assert.match(book.person.markdown, /remember me, I'm Kris/);
});
