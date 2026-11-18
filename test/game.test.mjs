// /api/game — Destiny's World Game Maker: world-spec validation, versioning, rollback, QAI2 generate. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
delete process.env.BLOB_READ_WRITE_TOKEN;
process.env.NEXUS_STORE = 'memory';
delete process.env.GAME_AUTOBUILD_CRON;
process.env.GAME_EDIT_KEY = 'test-edit-key';
const EDIT = { 'x-game-key': 'test-edit-key' };

const spec = await import('../api/_lib/game-spec.js');
const llm = await import('../api/_lib/llm.js');
const store = await import('../api/_lib/store.js');
const handler = (await import('../api/game.js')).default;

function call(method, query, body, headers = {}) {
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.statusCode = c; return this; },
      json(j) { resolve({ status: this.statusCode, body: j, headers: this.headers }); return this; }, end() { resolve({ status: this.statusCode, body: null, headers: this.headers }); return this; } };
    handler({ method, query, body, headers }, res);
  });
}
let reply = null; const prompts = [];
llm._models.qai2 = async (messages) => { prompts.push(messages); const r = typeof reply === 'function' ? reply(messages) : reply; return { text: typeof r === 'string' ? r : JSON.stringify(r), model: 'test-qai2' }; };
llm._models.gemini = async () => { throw new Error('gemini should not be needed'); };

test('normalizeSpec clamps numbers, enforces enums and caps creature totals', () => {
  const s = spec.normalizeSpec({ atmosphere: { fogDensity: 9, fogColor: 'red' }, props: [{ type: 'LAMP', position: [500, -500] }, { type: 'spaceship', position: [1, 1] }],
    creatures: Array.from({ length: 8 }, (_, i) => ({ id: 'g' + i, type: 'gaunt', count: 8 })), evil: true });
  assert.equal(s.atmosphere.fogDensity, 0.15);
  assert.equal(s.atmosphere.fogColor, '#0f1a1f');
  assert.equal(s.props[0].type, 'lamp');
  assert.deepEqual(s.props[0].position, [38, -38]);
  assert.equal(s.props[1].type, 'debris');
  assert.equal(s.creatures.reduce((n, c) => n + c.count, 0), spec.CAPS.creaturesTotal);
  assert.ok(!('evil' in s));
  assert.equal(s.schema, 'destiny-world-spec');
});
test('validateSpec reports unknown keys and unsupported types', () => {
  const v = spec.validateSpec({ props: [{ type: 'ufo', position: [0, 0] }], wat: 1 });
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /unknown key: wat/.test(e)));
  assert.ok(v.errors.some((e) => /ufo/.test(e)));
  assert.equal(spec.validateSpec(spec.defaultSpec()).ok, true);
});
test('applyOps handles set/add/update/remove and refuses prototype paths', () => {
  const base = spec.defaultSpec();
  const r = spec.applyOps(base, [
    { op: 'set', path: 'atmosphere.fogDensity', value: 0.06 },
    { op: 'add', path: 'props', value: [{ id: 'l1', type: 'lamp', position: [3, 3] }, { id: 'l2', type: 'lamp', position: [4, 4] }] },
    { op: 'update', path: 'props', id: 'l1', value: { intensity: 5 } },
    { op: 'remove', path: 'props', id: 'l2' },
    { op: 'set', path: '__proto__.polluted', value: 1 },
  ]);
  assert.equal(r.spec.atmosphere.fogDensity, 0.06);
  assert.equal(r.spec.props.length, 1);
  assert.equal(r.spec.props[0].intensity, 5);
  assert.equal(r.rejected.length, 1);
  assert.equal({}.polluted, undefined);
});
test('docs schema + sample are in sync with the code', () => {
  assert.deepEqual(JSON.parse(fs.readFileSync(new URL('../docs/world-spec.schema.json', import.meta.url), 'utf8')), spec.buildJsonSchema());
  const sample = JSON.parse(fs.readFileSync(new URL('../docs/world-spec.sample.json', import.meta.url), 'utf8'));
  assert.equal(spec.validateSpec(sample).ok, true);
});

test('GET op=get serves the default spec with CORS * before anything is saved', async () => {
  store._memoryBackend._reset();
  const r = await call('GET', { op: 'get', raw: '1' }, undefined, { origin: 'https://destinys-world-unity.vercel.app' });
  assert.equal(r.status, 200);
  assert.equal(r.headers['access-control-allow-origin'], '*');
  assert.equal(r.body.schema, 'destiny-world-spec');
  const pre = await call('OPTIONS', { op: 'get' }, undefined, { origin: 'null' });
  assert.equal(pre.status, 204);
});
test('put validates, versions, and rollback re-saves an old version', async () => {
  store._memoryBackend._reset();
  const bad = await call('POST', { op: 'put' }, { spec: { props: [{ type: 'ufo' }] } }, EDIT);
  assert.equal(bad.status, 400);
  const a = await call('POST', { op: 'put' }, { spec: { ...spec.defaultSpec(), props: [{ id: 'lamp_a', type: 'lamp', position: [2, 2] }] }, note: 'one lamp' }, EDIT);
  assert.equal(a.body.version, 1);
  const b = await call('POST', { op: 'put' }, { ops: [{ op: 'add', path: 'props', value: { id: 'lamp_b', type: 'lamp', position: [3, 3] } }], note: 'two lamps' }, EDIT);
  assert.equal(b.body.version, 2);
  assert.equal(b.body.spec.props.length, 2);
  const cur = await call('GET', { op: 'get' });
  assert.equal(cur.body.version, 2);
  const v1 = await call('GET', { op: 'get', v: '1' });
  assert.equal(v1.body.spec.props.length, 1);
  const rb = await call('POST', { op: 'rollback' }, { version: 1 }, EDIT);
  assert.equal(rb.body.version, 3);
  const list = await call('GET', { op: 'versions' });
  assert.deepEqual(list.body.versions.map((v) => v.v), [3, 2, 1, 0].slice(0, list.body.versions.length).filter((v) => v > 0));
  assert.equal((await call('GET', { op: 'get' })).body.spec.props.length, 1);
});
test('generate: QAI2 ops are validated and saved as a new version', async () => {
  store._memoryBackend._reset(); llm._resetBreaker(); prompts.length = 0;
  reply = { summary: 'Added three gaunts by the asylum and a lamp.', ops: [
    { op: 'add', path: 'creatures', value: { id: 'gaunts', type: 'gaunt', count: 3, spawn: { center: [0, 30], radius: 3 } } },
    { op: 'add', path: 'props', value: { id: 'gate_lamp', type: 'lamp', position: [4, 28] } },
    { op: 'add', path: 'props', value: { id: 'bad', type: 'teleporter', position: [0, 0] } },
  ] };
  const r = await call('POST', { op: 'generate' }, { instruction: 'add three gaunt creatures near the asylum and a lamp' }, EDIT);
  assert.equal(r.status, 200);
  assert.equal(r.body.via, 'qai2');
  assert.equal(r.body.saved, true);
  assert.equal(r.body.version, 1);
  assert.equal(r.body.spec.creatures[0].count, 3);
  assert.equal(r.body.spec.props.find((p) => p.id === 'bad').type, 'debris'); // unsupported type coerced
  assert.ok(r.body.errors.some((e) => /teleporter/.test(e)));
  assert.match(prompts[0][0].content, /destiny-world-spec/);
});
test('generate deep mode plans first, then builds; auto mode uses capped goals', async () => {
  store._memoryBackend._reset(); llm._resetBreaker(); prompts.length = 0;
  reply = (messages) => (/deep Game Maker mode/.test(messages[0].content) ? '- add a fire barrel at the gate' : { summary: 'Fire at the gate.', ops: [{ op: 'add', path: 'props', value: { id: 'fire1', type: 'fire', position: [5, 26] } }] });
  const r = await call('POST', { op: 'generate' }, { auto: true, cycle: 0, deep: true }, EDIT);
  assert.equal(r.body.saved, true);
  assert.equal(prompts.length, 2);
  assert.match(r.body.plan, /fire barrel/);
  const list = await call('GET', { op: 'versions' });
  assert.equal(list.body.versions[0].source, 'auto');
});
test('generate with no change does not save; cron is off by default', async () => {
  store._memoryBackend._reset(); llm._resetBreaker();
  reply = { summary: 'nothing', ops: [] };
  const r = await call('POST', { op: 'generate' }, { instruction: 'do nothing' }, EDIT);
  assert.equal(r.body.saved, false);
  const lockedCron = await call('GET', { op: 'cron' });
  assert.equal(lockedCron.status, 401);
  const c = await call('GET', { op: 'cron' }, undefined, EDIT);
  assert.match(c.body.skipped, /disabled by default/);
});

test('writes and cron require the editor key; reads stay public; unset key fails closed', async () => {
  store._memoryBackend._reset(); llm._resetBreaker(); prompts.length = 0;
  const saved = process.env.GAME_EDIT_KEY;
  process.env.GAME_EDIT_KEY = 'test-edit-key';
  const pub = await call('GET', { op: 'get' });
  assert.equal(pub.status, 200);
  assert.equal(pub.body.spec.schema, 'destiny-world-spec');
  const vers = await call('GET', { op: 'versions' });
  assert.equal(vers.status, 200);
  const schema = await call('GET', { op: 'schema' });
  assert.equal(schema.status, 200);

  const missing = await call('POST', { op: 'put' }, { spec: spec.defaultSpec() });
  assert.equal(missing.status, 401);
  assert.equal(missing.body.error, 'Locked: enter editor key');
  const wrong = await call('POST', { op: 'generate' }, { instruction: 'add a lamp' }, { 'x-game-key': 'wrong-key' });
  assert.equal(wrong.status, 401);
  assert.equal(prompts.length, 0);
  const rollback = await call('POST', { op: 'rollback' }, { version: 1 });
  assert.equal(rollback.status, 401);
  const cron = await call('GET', { op: 'cron' }, undefined, { 'x-game-key': 'wrong-key' });
  assert.equal(cron.status, 401);

  const byHeader = await call('POST', { op: 'put' }, { spec: spec.defaultSpec(), note: 'with header' }, EDIT);
  assert.equal(byHeader.status, 200);
  assert.equal(byHeader.body.version, 1);
  const byBody = await call('POST', { op: 'rollback' }, { version: 1, key: 'test-edit-key' });
  assert.equal(byBody.status, 200);
  assert.equal(byBody.body.version, 2);
  assert.equal(JSON.stringify(byBody.body).includes('test-edit-key'), false);

  delete process.env.GAME_EDIT_KEY;
  const closed = await call('POST', { op: 'put' }, { spec: spec.defaultSpec() }, EDIT);
  assert.equal(closed.status, 401);
  assert.equal(closed.body.error, 'Locked: enter editor key');
  const closedCron = await call('GET', { op: 'cron' }, undefined, EDIT);
  assert.equal(closedCron.status, 401);
  const stillPublic = await call('GET', { op: 'get' });
  assert.equal(stillPublic.status, 200);
  process.env.GAME_EDIT_KEY = saved;
});

test('game maker page keeps an editor key and explains a 401', () => {
  const html = fs.readFileSync(new URL('../game-maker/index.html', import.meta.url), 'utf8');
  assert.match(html, /Editor key/);
  assert.match(html, /x-game-key/);
  assert.match(html, /localStorage/);
  assert.match(html, /Locked: enter editor key/);
});
