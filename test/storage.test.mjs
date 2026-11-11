import test from 'node:test';
import assert from 'node:assert/strict';
import { selectStorage, toEntry, kvSlug, _setStorage } from '../api/_lib/cinlt.js';
import { needsEscort, ESCORT_SCORE } from '../api/_lib/reasoning.js';

const entries = [
  toEntry('qai2_knowledge', { id: 11, title: { raw: '13th Chamber Knowledge Pack: QSAM, ESCORT, SCORE' }, content: { raw: '<p>Keywords: qsam, escort, score, q-sink, universal codex</p><p>QSAM maps bits to rotation angles.</p>' } }),
  toEntry('system_docs', { id: 12, title: { raw: 'Modal cold start runbook' }, content: { raw: '<p>Triggers: cold start, modal down</p><p>Warm with /api/runner?op=warm.</p>' } }),
];

test('cinlt recall is topic-triggered: unrelated turn pulls nothing', () => {
  assert.deepEqual(selectStorage(entries, 'hey, how is your day going?'), []);
});
test('cinlt recall pulls the matching entry by keyword and strips the keywords line', () => {
  const hits = selectStorage(entries, 'What does QSAM do in the miner?');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, 11);
  assert.ok(hits[0].triggers.includes('qsam'));
  assert.ok(!/keywords:/i.test(hits[0].text));
});
test('cinlt recall matches multi-word triggers', () => {
  const hits = selectStorage(entries, 'is there a modal cold start right now?');
  assert.equal(hits[0].id, 12);
});
test('kv slugs are stable, readable and unique per path', () => {
  assert.equal(kvSlug('nexus/kv/session-u-1.json'), kvSlug('nexus/kv/session-u-1.json'));
  assert.notEqual(kvSlug('nexus/kv/session-u-1.json'), kvSlug('nexus/kv/session-u-2.json'));
  assert.match(kvSlug('nexus/pages/minds.json'), /^nexus-kv-pages-minds-[0-9a-f]{8}$/);
});
test('ESCORT/SCORE module only for technical turns', () => {
  assert.equal(needsEscort('hello'), false);
  assert.equal(needsEscort('thanks, talk later'), false);
  assert.equal(needsEscort('Calculate the QSAM angle for bit 1 at i=0, n=8'), true);
  assert.match(ESCORT_SCORE, /Enhanced Sequential Chain Of Reasoning & Targeting/);
});
test('_setStorage seeds the recall cache for runner tests', () => { _setStorage(null); _setStorage([{ id: 1, section: 'qai2_knowledge', title: 'Alpha topic', text: 'x', keywords: ['alpha'] }]); _setStorage(null); });

test('arithmetic helper gives exact values and skips dates/codes', async () => {
  const { arithmeticHint, evalArithmetic } = await import('../api/_lib/reasoning.js');
  assert.equal(evalArithmetic('17*23 + 2^10'), 1415);
  assert.equal(evalArithmetic('(3+4)*2 - 10/4'), 11.5);
  assert.match(arithmeticHint('what is -5 + 3*-2?'), /-5 \+ 3\*-2 = -11/);
  assert.equal(arithmeticHint('Meet 2026-11-11, call 555-1234, code PELICAN-42'), '');
  assert.equal(arithmeticHint('w = a b a^{-1} b^{-1}'), '');
});
