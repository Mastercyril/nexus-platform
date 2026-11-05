// normalizeUser / validUser and the default Gemini model order. No store, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validUser, normalizeUser } from '../api/_lib/http.js';
import { MODELS } from '../api/_lib/gemini.js';

test('normalizeUser folds Android ids and leaves an already-valid id unchanged', () => {
  assert.equal(normalizeUser('user_lead_joseph'), 'user-lead-joseph');
  assert.equal(validUser(normalizeUser('user_lead_joseph')), true);
  const uuid = '550E8400-E29B-41D4-A716-446655440000';
  assert.equal(normalizeUser('user_' + uuid), 'user-' + uuid.toLowerCase());
  assert.equal(normalizeUser('user-lead-joseph'), 'user-lead-joseph');
  assert.equal(normalizeUser('u-sync-test'), 'u-sync-test');
  assert.equal(normalizeUser('a--b'), 'a--b');
  assert.equal(normalizeUser('-abc'), '-abc');
  assert.equal(normalizeUser('abc-'), 'abc-');
  assert.equal(normalizeUser('---'), '---'); // already matches ^[a-z0-9-]{3,64}$
  assert.equal(normalizeUser('  User__Lead  '), 'user-lead');
  assert.equal(normalizeUser('a__b'), 'a-b');
  assert.equal(normalizeUser('a.b/c'), 'a-b-c');
  assert.equal(normalizeUser('___abc___'), 'abc');
  assert.equal(normalizeUser('___'), '');
  assert.equal(normalizeUser('***'), '');
  assert.equal(normalizeUser('--'), '');
  assert.equal(normalizeUser('ab'), 'ab');
  assert.equal(validUser(normalizeUser('ab')), false);
  assert.equal(validUser(normalizeUser('')), false);
  assert.equal(normalizeUser(''), '');
  assert.equal(normalizeUser(null), '');
  assert.equal(normalizeUser(undefined), '');
  assert.equal(normalizeUser(42), '');
  const capped = normalizeUser('u_' + 'c'.repeat(80));
  assert.equal(capped.length, 64);
  assert.equal(validUser(capped), true);
  assert.equal(normalizeUser(capped), capped);
  assert.equal(normalizeUser('A'.repeat(70)), 'a'.repeat(64));
  assert.equal(normalizeUser('  abc  '), 'abc');
});

test('GEMINI_MODELS defaults to flash-lite then gemini-3.8-flash', () => {
  const prev = process.env.GEMINI_MODELS;
  try {
    delete process.env.GEMINI_MODELS;
    assert.deepEqual(MODELS(), ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
    process.env.GEMINI_MODELS = '';
    assert.deepEqual(MODELS(), ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
    process.env.GEMINI_MODELS = ' m-primary , m-lite ';
    assert.deepEqual(MODELS(), ['m-primary', 'm-lite']);
    process.env.GEMINI_MODELS = 'only-one,, ,';
    assert.deepEqual(MODELS(), ['only-one']);
  } finally {
    if (prev === undefined) delete process.env.GEMINI_MODELS;
    else process.env.GEMINI_MODELS = prev;
  }
});
