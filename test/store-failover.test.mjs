// Blob store suspended (403) -> learning/session/brain-state writes fail over to the private cinlt WordPress site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MockAgent, setGlobalDispatcher } from 'undici';

process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_abc123_fake'; process.env.WPCOM_TOKEN = 'fake'; delete process.env.NEXUS_STORE;
const agent = new MockAgent(); agent.disableNetConnect(); setGlobalDispatcher(agent);
for (const o of ['https://abc123.private.blob.vercel-storage.com', 'https://vercel.com', 'https://blob.vercel-storage.com']) agent.get(o).intercept({ path: () => true, method: () => true }).reply(403, 'Forbidden: store suspended').persist();
const pages = new Map(); let seq = 100; const sites = new Set();
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(String(url)); const m = u.pathname.match(/\/sites\/(\d+)\/pages(?:\/(\d+))?$/); sites.add(m[1]);
  if (opts.method === 'POST') { const b = JSON.parse(opts.body); const id = m[2] ? +m[2] : ++seq; const cur = pages.get(id) || {}; const p = { ...cur, ...b, id, modified: new Date(Date.now() + seq++).toISOString(), content: { raw: b.content ?? cur.content?.raw }, title: { raw: b.title ?? cur.title?.raw } }; pages.set(id, p); return J(p); }
  if (m[2]) return pages.has(+m[2]) ? J(pages.get(+m[2])) : J({ code: 'rest_post_invalid_id' }, 404);
  const slug = u.searchParams.get('slug'); return J([...pages.values()].filter((p) => !slug || p.slug === slug));
};
const store = await import('../api/_lib/store.js');

test('suspended Blob: kv + page writes land on the cinlt WordPress site as private pages', async () => {
  assert.deepEqual(await store.kvUpdate('session-u-test', (x) => ({ ...x, n: (x.n || 0) + 1 }), {}), { n: 1 });
  assert.deepEqual(await store.kvUpdate('session-u-test', (x) => ({ ...x, n: (x.n || 0) + 1 }), {}), { n: 2 });
  await store.updatePage('minds', (m) => ({ ...m, learning: { weights: { qgenesis: 1.1 } } }));
  assert.equal((await store.getPage('minds')).state.learning.weights.qgenesis, 1.1);
  assert.deepEqual([...sites], ['252801881']);
  for (const p of pages.values()) { assert.equal(p.status, 'private'); assert.equal(p.parent, 9); }
  assert.match(store.storeKind(), /wordpress-cinlt/);
});
