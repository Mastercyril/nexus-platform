// Own-Q notebook + the daily reflection cycle. Offline: in-memory store, mocked model, no WordPress.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.GEMINI_API_KEY;
delete process.env.WPCOM_TOKEN;
delete process.env.WPCOM_USER;
delete process.env.WPCOM_APP_PASSWORD;
process.env.NEXUS_STORE = 'memory';
process.env.Q_EVOLVE_SECRET = 'test-secret';

const store = await import('../api/_lib/store.js');
const llm = await import('../api/_lib/llm.js');
const wp = await import('../api/_lib/wp.js');
const notebook = await import('../api/_lib/notebook.js');
const memoryApi = (await import('../api/memory.js')).default;
const evolveMod = await import('../api/q-evolve.js');

llm._resetBreaker();
llm._models.qai2 = async (msgs, o) => {
  const sys = msgs[0]?.content || '';
  if (/waking on your own/.test(sys)) {
    return JSON.stringify({ reflection: 'A new telescope went up. I want to keep looking past what I already know.', persona_prompt: 'I am Q. Today I learned a new telescope was tested, and I will look farther than I already do.', notes: [{ kind: 'fact', topic: 'sky', summary: 'A new telescope was tested.', details: 'From the public feed.' }] });
  }
  if (o.json) return JSON.stringify({ notes: [{ kind: 'fact', topic: 'name', summary: 'User is called Ada.', details: 'Said so directly.' }, { kind: 'style', topic: 'voice', summary: 'User likes long, natural answers.', details: '' }] });
  return 'ok';
};
llm._models.gemini = llm._models.qai2;
llm._models.backup = llm._models.qai2;

function invoke(handler, req) {
  return new Promise((resolve) => {
    const res = {
      code: 200, setHeader() {},
      status(c) { this.code = c; return this; },
      json(j) { resolve({ code: this.code, ...j }); return this; },
      end() { resolve({ code: this.code }); },
    };
    Promise.resolve(handler(req, res)).catch((e) => resolve({ code: 500, error: e.message }));
  });
}

test('face mode no longer ships a short-answer or format restriction', () => {
  const src = fs.readFileSync(new URL('../own-q/own-q.js', import.meta.url), 'utf8');
  assert.equal(src.includes('1-3 short'), false);
  assert.equal(src.includes('No markdown'), false);
  assert.match(src, /tauOpen = 0\.110/);
  assert.match(src, /tauClose = 0\.135/);
  assert.equal(src.includes('MOUTH_MAX'), false);
});

test('private notebook pages are always written as private', () => {
  const body = wp.privatePageBody({ slug: 'nexus-memory-q-self', title: 'Nexus memory q-self', parent: 9, content: '<p>notes</p>' });
  assert.equal(body.status, 'private');
  assert.equal(body.parent, 9);
  assert.equal(body.slug, 'nexus-memory-q-self');
});

test('learn stores the fact, the style note, and the full turn, then feeds them back', async () => {
  store._memoryBackend._reset();
  const learned = await invoke(memoryApi, { method: 'POST', query: { action: 'learn' }, headers: {}, body: { user: 'u-ada', source: 'own-q', turn: { user: 'My name is Ada and I like long answers.', assistant: 'Ada, I will remember that.' } } });
  assert.equal(learned.ok, true);
  assert.ok(learned.notes.some((n) => /Ada/.test(n.summary)));
  assert.ok(learned.notes.some((n) => n.kind === 'style'));
  assert.ok(learned.notes.some((n) => n.kind === 'episode' && /My name is Ada/.test(n.summary)));
  assert.equal(learned.wordpress.configured, false);
  const book = await invoke(memoryApi, { method: 'GET', query: { action: 'notebook', user: 'u-ada' }, headers: {} });
  assert.match(book.system, /User is called Ada/);
  assert.match(book.system, /long, natural answers/);
  assert.equal(/1-3 short|stay on topic|do not discuss/i.test(book.system), false);
  assert.equal(book.count >= 3, true);
});

test('q-evolve rejects a missing secret and stores a reflection when it matches', async () => {
  store._memoryBackend._reset();
  const denied = await invoke(evolveMod.default, { method: 'POST', headers: {}, body: {} });
  assert.equal(denied.code, 401);
  const fetchImpl = async (url) => {
    if (String(url).includes('wikipedia.org')) {
      return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ news: [{ story: 'Scientists test a new telescope.', links: [{ title: 'Telescope', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Telescope' } } }] }] }), text: async () => '' };
    }
    if (String(url).includes('algolia')) {
      return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ hits: [{ title: 'A new compiler paper', url: 'https://example.com/compiler', objectID: '1' }] }), text: async () => '' };
    }
    return { ok: true, headers: { get: () => 'application/xml' }, json: async () => ({}), text: async () => '' };
  };
  const out = await evolveMod.evolveCycle({ fetchImpl });
  assert.match(out.reflection, /telescope/i);
  assert.match(out.persona_prompt, /telescope/i);
  assert.equal(out.explored[0].source, 'wikipedia-current-events');
  assert.ok(out.explored.some((e) => e.source === 'hacker-news'));
  assert.equal(out.stored_as, 'q-self');
  assert.equal(out.wordpress.configured, false);
  assert.equal(out.prompt_updated, true);
  const saved = await store.listRecords('memory', { user: 'q-self', limit: 20 });
  assert.ok(saved.some((m) => m.kind === 'self-note' && /telescope/i.test(m.summary)));
  assert.ok(saved.some((m) => m.topic === 'persona-prompt' && /look farther/i.test(m.summary)));
  assert.ok(saved.some((m) => /new telescope was tested/i.test(m.summary)));
  const book = await notebook.loadNotebook('q-self');
  assert.match(book.system, /YOUR CURRENT PERSONA AND KNOWLEDGE/);
  assert.match(book.system, /look farther/i);
  const prose = 'I sat with the telescope story. I want to remember to look farther than I already do.';
  assert.equal(evolveMod.pickReflection({ text: prose }), prose);
  const prev = llm._models.qai2;
  llm._models.qai2 = async () => prose;
  llm._models.gemini = llm._models.qai2;
  llm._models.backup = llm._models.qai2;
  store._memoryBackend._reset();
  const plain = await evolveMod.evolveCycle({ fetchImpl });
  llm._models.qai2 = prev; llm._models.gemini = prev; llm._models.backup = prev;
  assert.equal(plain.reflection, prose);
  assert.match(plain.persona_prompt, /look farther/i);
  const kept = await store.listRecords('memory', { user: 'q-self', limit: 10 });
  assert.ok(kept.some((m) => m.summary === prose));
  assert.ok(kept.some((m) => m.topic === 'persona-prompt'));
});

test('oidc claim checks accept only this repo and workflow', () => {
  const ok = {
    iss: 'https://token.actions.githubusercontent.com',
    aud: 'q-evolve-old-nexus',
    repository: 'Mastercyril/nexus-platform',
    job_workflow_ref: 'Mastercyril/nexus-platform/.github/workflows/q-evolve.yml@refs/heads/master',
    exp: Math.floor(Date.now() / 1000) + 300,
  };
  assert.equal(evolveMod.oidcClaimsOk(ok), true);
  assert.equal(evolveMod.oidcClaimsOk({ ...ok, repository: 'someone/else' }), false);
  assert.equal(evolveMod.oidcClaimsOk({ ...ok, aud: 'wrong' }), false);
  assert.equal(evolveMod.oidcClaimsOk({ ...ok, job_workflow_ref: 'Mastercyril/nexus-platform/.github/workflows/other.yml@refs/heads/master' }), false);
});

test('renderLearned puts the latest persona prompt first', () => {
  const system = notebook.renderLearned(
    [{ kind: 'fact', topic: 'name', summary: 'User is called Ada.' }],
    [
      { kind: 'style', topic: 'persona-prompt', summary: 'I am Q and I just learned about Mercury orbit insertion.', details: 'I am Q and I just learned about Mercury orbit insertion.', ts: '2026-11-30T00:00:00Z' },
      { kind: 'self-note', topic: 'reflection', summary: 'Older journal entry.' },
    ],
  );
  const personaAt = system.indexOf('YOUR CURRENT PERSONA AND KNOWLEDGE');
  const mercuryAt = system.indexOf('Mercury orbit insertion');
  const adaAt = system.indexOf('User is called Ada');
  assert.ok(personaAt >= 0 && mercuryAt > personaAt && adaAt > mercuryAt);
});
