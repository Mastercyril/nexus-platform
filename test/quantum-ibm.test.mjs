import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildHistogram as histogramFromSource, histogramStory as storyFromSource } from '../quantum-calculator/src/histogram.ts';
import { buildHistogram as histogramFromBundle, histogramStory as storyFromBundle } from '../api/_lib/histogram.js';
import { circuitToOpenQasm, extractIbmCounts, ibmIsaQasm, qasmForIbmBackend, readIbmEnv } from '../api/_lib/ibm-quantum.js';
import { handleQuantum } from '../api/_lib/quantum-route.js';
import { bellGates, buildTemplate, cAdd, cMul, ryGate, rzGate } from '../quantum-calculator/src/engine.ts';

const TOKEN = 'test-ibm-api-key-not-a-real-secret';
const IAM = 'iam-bearer-token-not-the-api-key';
const CRN = 'crn:v1:bluemix:public:quantum-computing:us-east:a/account:instance::';

function invoke(body, { method = 'POST', query = {}, env = {}, fetchImpl, headers = {} } = {}) {
  return new Promise((resolve) => {
    const req = { method, query, headers, body };
    const res = {
      code: 200,
      h: {},
      setHeader(k, v) { this.h[k] = v; },
      status(c) { this.code = c; return this; },
      json(j) { resolve({ code: this.code, body: j }); return this; },
      end() { resolve({ code: this.code, body: null }); },
    };
    handleQuantum(req, res, { env, fetch: fetchImpl || (async () => { throw new Error('fetch should not have been called'); }) });
  });
}

function scriptedFetch(steps) {
  const calls = [];
  const queue = [...steps];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    const step = queue.shift();
    if (!step) throw new Error(`unexpected fetch ${url}`);
    return {
      ok: (step.status || 200) < 400,
      status: step.status || 200,
      text: async () => JSON.stringify(step.body ?? {}),
    };
  };
  return { fn, calls };
}

function envWithToken(label, extra = {}) {
  return { IBM_QUANTUM_TOKEN: `${TOKEN}-${label}`, QISKIT_IBM_INSTANCE: CRN, ...extra };
}

function iamStep() {
  return { body: { access_token: IAM, expires_in: 3600 } };
}

function lineCoupling(n = 32) {
  const edges = [];
  for (let i = 0; i < n - 1; i++) edges.push([i, i + 1], [i + 1, i]);
  return edges;
}

function heronConfigStep() {
  return {
    body: {
      backend_name: 'ibm_fez',
      n_qubits: 156,
      basis_gates: ['cz', 'id', 'rz', 'sx', 'x'],
      coupling_map: lineCoupling(32),
    },
  };
}

test('histogram bundle matches the TypeScript chart model', () => {
  const input = {
    path: 'local-simulator',
    counts: { '00': 480, '11': 544 },
    probabilities: { '00': 0.5, '11': 0.5 },
    entropy: 1,
    shots: 1024,
    nQubits: 2,
    isSparse: false,
    activeStates: 2,
    executionTimeMs: 1.2,
    status: 'completed',
  };
  assert.equal(storyFromBundle(histogramFromBundle(input)), storyFromSource(histogramFromSource(input)));
});

test('Bell local histogram story has both bars and is not labeled IBM', () => {
  const model = histogramFromSource({
    path: 'local-simulator',
    counts: { '00': 500, '11': 524 },
    probabilities: { '00': 0.5, '11': 0.5 },
    entropy: 1,
    shots: 1024,
    nQubits: 2,
    isSparse: false,
    activeStates: 2,
    executionTimeMs: 0.4,
    status: 'completed',
  });
  const story = histogramStoryText(model);
  assert.match(story, /^Local simulator/);
  assert.match(story, /\|00> 500/);
  assert.match(story, /\|11> 524/);
  assert.match(story, /bar 100/);
  assert.match(story, /entropy 1\.000000/);
  assert.match(story, /dense/);
  assert.doesNotMatch(story, /IBM/);
  assert.equal(model.rows.length, 2);
  assert.ok(model.rows.every((row) => row.widthPct > 0));
});

test('POST simulate Bell returns a local histogram and does not call IBM', async () => {
  let called = false;
  const res = await invoke({
    nQubits: 2,
    shots: 2000,
    gates: bellGates(),
  }, {
    fetchImpl: async () => { called = true; throw new Error('network'); },
  });
  assert.equal(called, false);
  assert.equal(res.code, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.path, 'local-simulator');
  assert.equal(res.body.label, 'Local simulator');
  assert.equal(res.body.histogram.title, 'Local simulator');
  assert.equal(res.body.histogram.kind, 'counts');
  const bits = res.body.histogram.rows.map((row) => row.bitstring).sort();
  assert.deepEqual(bits, ['00', '11']);
  assert.equal((res.body.result.counts['00'] || 0) + (res.body.result.counts['11'] || 0), 2000);
  assert.equal((res.body.result.counts['01'] || 0) + (res.body.result.counts['10'] || 0), 0);
  assert.ok(Math.abs(res.body.result.vonNeumannEntropy - 1) < 1e-9);
  assert.equal(res.body.result.escortSuppression, 348);
  assert.match(res.body.displayScoresNote, /Prototype display scores/);
  assert.equal(JSON.stringify(res.body).includes('IBM ·'), false);
});

test('omitted mode stays on the local simulator, including a QSAM template', async () => {
  const res = await invoke({ template: 'qsam-12', shots: 32 });
  assert.equal(res.code, 200);
  assert.equal(res.body.path, 'local-simulator');
  assert.equal(res.body.template, 'qsam-12');
  assert.equal(res.body.histogram.kind, 'counts');
  assert.ok(res.body.histogram.rows.length >= 1);
  assert.equal(res.body.result.nQubits, 12);
  assert.equal(res.body.result.isSparse, false);
  assert.equal(res.body.result.escortSuppression, 348);
  assert.equal(res.body.result.scoreFidelity, 98.5);
});

test('QSAM kernel template uses the kernel angle and returns counts', async () => {
  const res = await invoke({ template: 'qsam-kernel-12', bits: '10', shots: 16 });
  assert.equal(res.code, 200);
  assert.equal(res.body.result.nQubits, 12);
  assert.equal(res.body.histogram.title, 'Local simulator');
  assert.equal(res.body.histogram.kind, 'counts');
  assert.ok(res.body.histogram.rows.some((row) => row.count > 0 && row.widthPct > 0));
});

test('IBM mode without a token returns the Vercel setup error and no counts', async () => {
  let called = false;
  const res = await invoke({
    mode: 'ibm',
    confirm: true,
    backend: 'ibm_fez',
    nQubits: 2,
    shots: 128,
    gates: bellGates(),
  }, { fetchImpl: async () => { called = true; throw new Error('network'); } });
  assert.equal(called, false);
  assert.equal(res.code, 503);
  assert.equal(res.body.ok, false);
  assert.match(res.body.error, /IBM_QUANTUM_TOKEN/);
  assert.match(res.body.error, /no results were invented/i);
  assert.equal(res.body.result, null);
  assert.equal(res.body.histogram.kind, 'error');
  assert.equal(res.body.histogram.rows.length, 0);
});

test('IBM mode without confirm does not call IBM', async () => {
  let called = false;
  const res = await invoke({
    mode: 'ibm',
    backend: 'ibm_fez',
    template: 'bell',
  }, { env: envWithToken('confirm'), fetchImpl: async () => { called = true; throw new Error('network'); } });
  assert.equal(called, false);
  assert.equal(res.code, 400);
  assert.match(res.body.error, /confirm/i);
  assert.equal(res.body.result, null);
  assert.equal(res.body.histogram.kind, 'error');
  assert.equal(res.body.histogram.rows.length, 0);
});

test('mocked IBM Bell result becomes an IBM histogram and the token stays off the response', async () => {
  const { fn, calls } = scriptedFetch([
    iamStep(),
    heronConfigStep(),
    { body: { id: 'job-bell-1', backend: 'ibm_fez' } },
    { body: { id: 'job-bell-1', backend: 'ibm_fez', status: 'Completed' } },
    { body: { counts: { '00': 400, '11': 624 } } },
  ]);
  const res = await invoke({
    mode: 'ibm',
    confirm: true,
    backend: 'ibm_fez',
    nQubits: 2,
    shots: 1024,
    gates: bellGates(),
    waitMs: 0,
  }, { env: envWithToken('bell'), fetchImpl: fn });
  assert.equal(res.code, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.path, 'ibm');
  assert.equal(res.body.jobId, 'job-bell-1');
  assert.equal(res.body.histogram.title, 'IBM · ibm_fez');
  assert.equal(res.body.histogram.kind, 'counts');
  assert.equal(res.body.histogram.jobId, 'job-bell-1');
  const story = storyFromSource(res.body.histogram);
  assert.match(story, /IBM · ibm_fez/);
  assert.match(story, /job job-bell-1/);
  assert.match(story, /\|00> 400/);
  assert.match(story, /\|11> 624/);
  assert.ok(res.body.histogram.rows.every((row) => row.widthPct > 0));
  assert.equal(res.body.result.escortSuppression, undefined);
  const blob = JSON.stringify(res.body);
  assert.equal(blob.includes(TOKEN), false);
  assert.equal(blob.includes(IAM), false);
  assert.equal(calls[0].url, 'https://iam.cloud.ibm.com/identity/token');
  assert.match(String(calls[0].init.body), new RegExp(`apikey=${TOKEN}`));
  assert.equal(calls[1].url, 'https://quantum.cloud.ibm.com/api/v1/backends/ibm_fez/configuration');
  assert.equal(calls[2].url, 'https://quantum.cloud.ibm.com/api/v1/jobs');
  assert.equal(calls[2].init.headers.Authorization, `Bearer ${IAM}`);
  assert.equal(calls[2].init.headers['Service-CRN'], CRN);
  assert.equal(String(calls[2].init.body).includes(TOKEN), false);
  const submitted = JSON.parse(calls[2].init.body);
  assert.equal(submitted.program_id, 'sampler');
  assert.equal(submitted.backend, 'ibm_fez');
  assert.equal(submitted.params.options.transpilation, undefined);
  assert.match(submitted.params.pubs[0][0], /sx q\[0\];/);
  assert.match(submitted.params.pubs[0][0], /cz q\[0\], q\[1\];/);
  assert.doesNotMatch(submitted.params.pubs[0][0], /\bry\(|\bh q\[|\bcx q\[/);
  assert.equal(calls.some((call) => call.url.includes('/results')), true);
});

test('qiskit count strings are reversed so qubit 0 is the left bit', async () => {
  const { fn } = scriptedFetch([
    iamStep(),
    heronConfigStep(),
    { body: { id: 'job-order', backend: 'ibm_kingston' } },
    { body: { id: 'job-order', backend: 'ibm_kingston', status: 'Completed' } },
    { body: { results: [{ data: { c: { '01': 30, '10': 70 } } }] } },
  ]);
  const res = await invoke({
    mode: 'ibm',
    confirm: true,
    backend: 'ibm_kingston',
    template: 'bell',
    shots: 100,
    waitMs: 0,
  }, { env: envWithToken('order'), fetchImpl: fn });
  assert.equal(res.body.histogram.title, 'IBM · ibm_kingston');
  const counts = Object.fromEntries(res.body.histogram.rows.map((row) => [row.bitstring, row.count]));
  assert.equal(counts['10'], 30);
  assert.equal(counts['01'], 70);
});

test('BitArray shots become histogram counts', () => {
  const extracted = extractIbmCounts({
    results: [{ data: { c: { num_bits: 2, array: [[1], [2], [1]] } } }],
  }, 2, 3);
  assert.deepEqual(extracted.counts, { '10': 2, '01': 1 });
});

test('Sampler REST hex samples become qubit-0-left shot counts', () => {
  // Shape from the Sampler REST guide: results[0].data.c.samples === ['0x3', '0x0', ...].
  // A 2-qubit Bell job returns this shape. The low bit is qubit 0, printed on the left:
  // 0x0 -> 00, 0x1 -> 10, 0x2 -> 01, 0x3 -> 11.
  const samples = [
    '0x3', '0x0', '0x2', '0x1', '0x0', '0x3', '0x0', '0x3', '0x1', '0x2',
    '0x2', '0x0', '0x2', '0x0', '0x3', '0x3', '0x2', '0x0', '0x1', '0x0',
  ];
  const shots = samples.length;
  const extracted = extractIbmCounts({
    results: [{ data: { c: { samples } } }],
  }, 2, shots);
  assert.equal(extracted.countsFrom, 'samples');
  assert.deepEqual(extracted.counts, { '00': 7, '10': 3, '01': 5, '11': 5 });
  assert.equal(Object.values(extracted.counts).reduce((sum, count) => sum + count, 0), shots);

  const meas = extractIbmCounts({
    results: [{ data: { meas: { samples: ['0x0', '0x3', '0x3'] } } }],
  }, 2, 3);
  assert.equal(meas.countsFrom, 'samples');
  assert.deepEqual(meas.counts, { '00': 1, '11': 2 });

  const bare = extractIbmCounts([
    { data: { c: { samples: ['0x1', '0x2'] } } },
  ], 2, 2);
  assert.equal(bare.countsFrom, 'samples');
  assert.deepEqual(bare.counts, { '10': 1, '01': 1 });

  const bareList = extractIbmCounts({ results: ['0x0', '0x3', '0x3'] }, 2, 3);
  assert.equal(bareList.countsFrom, 'samples');
  assert.deepEqual(bareList.counts, { '00': 1, '11': 2 });

  const bareRegister = extractIbmCounts({
    results: [{ data: { c: ['0x1', '0x1'] } }],
  }, 2, 2);
  assert.deepEqual(bareRegister.counts, { '10': 2 });

  assert.equal(extractIbmCounts({ results: [{ data: { c: { samples: [] } } }] }, 2, 0), null);
  assert.equal(extractIbmCounts({ results: [{ data: { c: { samples: ['not-hex'] } } }] }, 2, 1), null);
  assert.equal(extractIbmCounts({ results: [{ data: { c: { note: 'finished' } } }] }, 2, 1), null);
});

test('a queued IBM job stays pending and does not invent counts', async () => {
  const { fn, calls } = scriptedFetch([
    iamStep(),
    heronConfigStep(),
    { body: { id: 'job-wait', backend: 'ibm_fez' } },
    { body: { id: 'job-wait', backend: 'ibm_fez', status: 'Queued' } },
  ]);
  const res = await invoke({
    mode: 'ibm',
    confirm: true,
    backend: 'ibm_fez',
    template: 'bell',
    waitMs: 0,
  }, { env: envWithToken('queued'), fetchImpl: fn });
  assert.equal(res.body.ok, true);
  assert.equal(res.body.status, 'Queued');
  assert.equal(res.body.jobId, 'job-wait');
  assert.equal(res.body.result, null);
  assert.equal(res.body.histogram.kind, 'pending');
  assert.equal(res.body.histogram.rows.length, 0);
  assert.match(res.body.histogram.message, /No counts were invented/);
  assert.equal(calls.some((call) => call.url.includes('/results')), false);
});

test('a failed IBM job shows the IBM error and no counts', async () => {
  const { fn } = scriptedFetch([
    iamStep(),
    heronConfigStep(),
    { body: { id: 'job-fail', backend: 'ibm_fez' } },
    { body: { id: 'job-fail', backend: 'ibm_fez', status: 'Failed', state: { status: 'Failed', reason: 'backend offline' } } },
  ]);
  const res = await invoke({
    mode: 'ibm',
    confirm: true,
    backend: 'ibm_fez',
    template: 'bell',
    waitMs: 0,
  }, { env: envWithToken('failed'), fetchImpl: fn });
  assert.equal(res.body.ok, false);
  assert.match(res.body.error, /backend offline/);
  assert.equal(res.body.result, null);
  assert.equal(res.body.histogram.kind, 'error');
  assert.equal(res.body.histogram.rows.length, 0);
  assert.equal(JSON.stringify(res.body).includes('"00"'), false);
});

test('several IBM instances are named and no job is submitted', async () => {
  const { fn, calls } = scriptedFetch([
    iamStep(),
    { body: { resources: [
      { id: CRN, name: 'open-instance', region_id: 'us-east', resource_id: 'quantum-computing' },
      { id: 'crn:v1:bluemix:public:quantum-computing:eu-de:a/account:other::', name: 'paid-instance', region_id: 'eu-de', resource_id: 'quantum-computing' },
    ] } },
  ]);
  const res = await invoke({
    mode: 'ibm',
    confirm: true,
    backend: 'ibm_fez',
    template: 'bell',
  }, { env: { IBM_QUANTUM_TOKEN: `${TOKEN}-instances` }, fetchImpl: fn });
  assert.equal(res.code, 409);
  assert.match(res.body.error, /open-instance/);
  assert.match(res.body.error, /QISKIT_IBM_INSTANCE/);
  assert.equal(calls.some((call) => String(call.url).includes('/jobs')), false);
  assert.equal(JSON.stringify(res.body).includes(TOKEN), false);
});

test('OpenQASM expands chamber gates and refuses a 250-qubit IBM submit', () => {
  const qasm = circuitToOpenQasm(3, [
    { name: 'CACP', qubits: [0] },
    { name: 'CPAR', qubits: [1] },
    { name: 'AQBB', qubits: [2] },
    { name: 'CX', qubits: [0, 1] },
  ]);
  assert.match(qasm, /p\(pi\/3\) q\[0\]/);
  assert.match(qasm, /ry\(pi\/5\) q\[1\]/);
  assert.match(qasm, /ry\(pi\/5\) q\[2\]/);
  assert.match(qasm, /rz\(pi\/3\) q\[2\]/);
  assert.match(qasm, /cx q\[0\], q\[1\]/);
  assert.throws(() => circuitToOpenQasm(250, [{ name: 'H', qubits: [0] }]), /32 qubits/);
  assert.throws(() => ibmIsaQasm(250, [{ name: 'H', qubits: [0] }]), /32 qubits/);
});

test('Ry decomposes into rz and sx, and CX follows the backend basis', () => {
  const ry = ibmIsaQasm(1, [{ name: 'Ry', qubits: [0], theta: Math.PI / 5 }]);
  assert.doesNotMatch(ry, /\bry\(|\bh q\[|\bcx |\bcz |\becr /);
  assert.match(ry, /sx q\[0\];/);
  assert.match(ry, /rz\(/);
  assert.ok(overlap(runQasm(ry), apply1([one(), zero()], 0, ryGate(Math.PI / 5))) > 1 - 1e-8);

  const chamber = ibmIsaQasm(3, [
    { name: 'CACP', qubits: [0] },
    { name: 'CPAR', qubits: [1] },
    { name: 'AQBB', qubits: [2] },
    { name: 'H', qubits: [0] },
    { name: 'S', qubits: [1] },
    { name: 'T', qubits: [2] },
  ]);
  assert.doesNotMatch(chamber, /\bry\(|\bp\(|\bh q\[|\bs q\[|\bt q\[/);
  assert.match(chamber, /rz\(pi\/3\) q\[0\]/);
  assert.match(chamber, /sx q\[1\]/);
  assert.match(chamber, /rz\(pi\/3\) q\[2\]/);

  const qsam = buildTemplate('qsam-12');
  const placed = ibmIsaQasm(qsam.nQubits, qsam.gates, {
    backend: 'ibm_fez',
    basisGates: ['cz', 'id', 'rz', 'sx', 'x'],
    couplingMap: lineCoupling(12),
  });
  assert.doesNotMatch(placed, /\bry\(|\bh q\[|\bcx q\[|\bp\(/);
  assert.equal((placed.match(/\bcz /g) || []).length, 11);
  assert.match(placed, /c = measure q;/);

  const heronBell = ibmIsaQasm(2, bellGates(), {
    basisGates: ['cz', 'rz', 'sx', 'x'],
    couplingMap: lineCoupling(2),
  });
  const bell = [c(1 / Math.sqrt(2)), zero(), zero(), c(1 / Math.sqrt(2))];
  assert.ok(overlap(runQasm(heronBell), bell) > 1 - 1e-8);

  const eagle = ibmIsaQasm(2, bellGates(), {
    backend: 'ibm_sherbrooke',
    basisGates: ['ecr', 'id', 'rz', 'sx', 'x'],
    couplingMap: [[1, 0]],
  });
  assert.match(eagle, /ecr q\[1\], q\[0\];/);
  assert.doesNotMatch(eagle, /\bry\(|\bcx |\bcz /);
  assert.ok(overlap(runQasm(eagle), bell) > 1 - 1e-8);

  const moved = ibmIsaQasm(2, bellGates(), {
    basisGates: ['cz', 'sx', 'x', 'rz'],
    couplingMap: [[4, 5], [5, 4]],
  });
  assert.match(moved, /cz q\[4\], q\[5\];/);
  assert.match(moved, /c\[0\] = measure q\[4\];/);
  assert.match(moved, /c\[1\] = measure q\[5\];/);
  assert.ok(overlap(logicalState(runQasm(moved), [4, 5]), bell) > 1 - 1e-8);

  const routed = ibmIsaQasm(3, [
    { name: 'H', qubits: [0] },
    { name: 'CX', qubits: [0, 2] },
  ], { basisGates: ['cz', 'rz', 'sx', 'x'], couplingMap: lineCoupling(3) });
  assert.doesNotMatch(routed, /\bcx |\bry\(/);
  const routedLayout = [...routed.matchAll(/c\[(\d+)\] = measure q\[(\d+)\];/g)];
  const layout = routedLayout.length
    ? routedLayout.sort((a, b) => Number(a[1]) - Number(b[1])).map((match) => Number(match[2]))
    : [0, 1, 2];
  const ghzLike = Array.from({ length: 8 }, () => zero());
  ghzLike[0] = c(1 / Math.sqrt(2));
  ghzLike[1 | 4] = c(1 / Math.sqrt(2));
  assert.ok(overlap(logicalState(runQasm(routed), layout), ghzLike) > 1 - 1e-8);

  assert.throws(() => ibmIsaQasm(3, [
    { name: 'CX', qubits: [0, 1] },
    { name: 'CX', qubits: [1, 2] },
  ], { basisGates: ['cz'], couplingMap: [[0, 1], [2, 3]] }), /no path of 3/);

  const simulator = qasmForIbmBackend('ibm_qasm_simulator', 1, [{ name: 'Ry', qubits: [0], theta: 0.4 }]);
  assert.match(simulator, /ry\(/);
  assert.doesNotMatch(simulator, /\bsx /);
});

function c(re, im = 0) {
  return { re, im };
}

function zero() {
  return c(0, 0);
}

function one() {
  return c(1, 0);
}

const SX = [[c(0.5, 0.5), c(0.5, -0.5)], [c(0.5, -0.5), c(0.5, 0.5)]];
const X = [[c(0), c(1)], [c(1), c(0)]];
const s2 = 1 / Math.sqrt(2);
const ECR = [
  [c(0), c(s2), c(0), c(0, s2)],
  [c(s2), c(0), c(0, -s2), c(0)],
  [c(0), c(0, s2), c(0), c(s2)],
  [c(0, -s2), c(0), c(s2), c(0)],
];

function parseAngle(text) {
  if (text === 'pi') return Math.PI;
  if (text === '-pi') return -Math.PI;
  const frac = text.match(/^(-?)pi\/(\d+)$/);
  if (frac) return (frac[1] ? -1 : 1) * Math.PI / Number(frac[2]);
  return Number(text);
}

function apply1(state, q, mat) {
  const bit = 1 << q;
  const out = state.map(() => zero());
  for (let i = 0; i < state.length; i++) {
    if (i & bit) continue;
    const j = i | bit;
    out[i] = cAdd(cMul(mat[0][0], state[i]), cMul(mat[0][1], state[j]));
    out[j] = cAdd(cMul(mat[1][0], state[i]), cMul(mat[1][1], state[j]));
  }
  return out;
}

function apply2(state, qLow, qHigh, mat) {
  const low = 1 << qLow;
  const high = 1 << qHigh;
  const out = state.map(() => zero());
  for (let i = 0; i < state.length; i++) {
    if ((i & low) || (i & high)) continue;
    const idx = [i, i | low, i | high, i | low | high];
    for (let row = 0; row < 4; row++) {
      let acc = zero();
      for (let col = 0; col < 4; col++) acc = cAdd(acc, cMul(mat[row][col], state[idx[col]]));
      out[idx[row]] = acc;
    }
  }
  return out;
}

function runQasm(qasm) {
  const width = Number(qasm.match(/qubit\[(\d+)\]/)[1]);
  let state = Array.from({ length: 2 ** width }, () => zero());
  state[0] = one();
  for (const line of qasm.split('\n')) {
    const rz = line.match(/^rz\(([^)]+)\) q\[(\d+)\];$/);
    const oneQ = line.match(/^(sx|x) q\[(\d+)\];$/);
    const two = line.match(/^(cz|ecr) q\[(\d+)\], q\[(\d+)\];$/);
    if (rz) state = apply1(state, Number(rz[2]), rzGate(parseAngle(rz[1])));
    else if (oneQ) state = apply1(state, Number(oneQ[2]), oneQ[1] === 'sx' ? SX : X);
    else if (two && two[1] === 'cz') {
      const a = Number(two[2]);
      const b = Number(two[3]);
      const mask = (1 << a) | (1 << b);
      state = state.map((amp, i) => ((i & mask) === mask ? c(-amp.re, -amp.im) : amp));
    } else if (two) state = apply2(state, Number(two[2]), Number(two[3]), ECR);
  }
  return state;
}

function logicalState(state, layout) {
  const out = Array.from({ length: 2 ** layout.length }, () => zero());
  for (let phys = 0; phys < state.length; phys++) {
    let logical = 0;
    for (let i = 0; i < layout.length; i++) if ((phys >> layout[i]) & 1) logical |= 1 << i;
    out[logical] = cAdd(out[logical], state[phys]);
  }
  return out;
}

function overlap(left, right) {
  let re = 0;
  let im = 0;
  for (let i = 0; i < left.length; i++) {
    re += left[i].re * right[i].re + left[i].im * right[i].im;
    im += left[i].re * right[i].im - left[i].im * right[i].re;
  }
  return re * re + im * im;
}

test('the calculator source does not read the IBM token', () => {
  const page = fs.readFileSync('quantum-calculator/src/QuantumCalculator.tsx', 'utf8');
  assert.doesNotMatch(page, /NEXT_PUBLIC_|VITE_IBM|process\.env/);
  const route = fs.readFileSync('api/quantum.js', 'utf8');
  assert.match(route, /IBM_QUANTUM_TOKEN/);
  assert.doesNotMatch(route, /NEXT_PUBLIC_/);
});

test('GET config reports whether a token is configured without revealing it', async () => {
  const hidden = await invoke(undefined, { method: 'GET', query: { op: 'config' } });
  assert.equal(hidden.body.configured, false);
  assert.equal(hidden.body.defaultMode, 'simulate');
  assert.equal(hidden.body.rtc, null);
  assert.ok(hidden.body.templates.some((template) => template.id === 'qsam-12'));
  assert.ok(hidden.body.templates.some((template) => template.id === 'chamber-locals'));
  assert.equal(JSON.stringify(hidden.body).includes(TOKEN), false);
  const shown = await invoke(undefined, { method: 'GET', query: {}, env: envWithToken('config') });
  assert.equal(shown.body.configured, true);
  assert.equal(JSON.stringify(shown.body).includes(TOKEN), false);
  assert.equal(JSON.stringify(shown.body).includes(CRN), false);
});

test('readIbmEnv prefers a long full token and otherwise joins the two halves', () => {
  const full = 'ibm-test-token-value-0001';
  const later = 'qiskit-ibm-token-long-enough';
  const partA = '  ibm-test-half-a-  ';
  const partB = ' ibm-test-half-b ';
  const joined = 'ibm-test-half-a-ibm-test-half-b';
  const instance = 'crn:v1:bluemix:public:quantum-computing:eu-de:a/account:instance::';

  const preferred = readIbmEnv({
    IBM_QUANTUM_TOKEN: `  ${full}  `,
    QISKIT_IBM_TOKEN: later,
    IBM_QUANTUM_TOKEN_A: partA,
    IBM_QUANTUM_TOKEN_B: partB,
    QISKIT_IBM_INSTANCE: instance,
    IBM_QUANTUM_REGION: ' eu-de ',
    IBM_QUANTUM_API_VERSION: ' 2026-04-15 ',
  });
  assert.equal(preferred.token, full);
  assert.equal(preferred.configured, true);
  assert.equal(preferred.instance, instance);
  assert.equal(preferred.region, 'eu-de');
  assert.equal(preferred.apiVersion, '2026-04-15');
  assert.equal(preferred.instanceConfigured, true);

  const fromLaterKey = readIbmEnv({
    IBM_QUANTUM_TOKEN: 'too-short',
    QISKIT_IBM_TOKEN: ` ${later} `,
    IBM_QUANTUM_TOKEN_A: partA,
    IBM_QUANTUM_TOKEN_B: partB,
  });
  assert.equal(fromLaterKey.token, later);

  const fromApiKey = readIbmEnv({
    IBM_QUANTUM_TOKEN: 'x'.repeat(19),
    IBM_QUANTUM_API_KEY: full,
  });
  assert.equal(fromApiKey.token, full);

  const fromHalves = readIbmEnv({
    IBM_QUANTUM_TOKEN: 'x'.repeat(19),
    QISKIT_IBM_TOKEN: '   ',
    IBM_QUANTUM_API_KEY: 12345678901234567890,
    IBM_QUANTUM_TOKEN_A: partA,
    IBM_QUANTUM_TOKEN_B: partB,
    IBM_QUANTUM_CRN: instance,
  });
  assert.equal(fromHalves.token, joined);
  assert.equal(fromHalves.configured, true);
  assert.equal(fromHalves.instance, instance);
  assert.equal(fromHalves.region, '');
  assert.equal(fromHalves.apiVersion, '2026-04-15');

  const missingHalf = readIbmEnv({
    IBM_QUANTUM_TOKEN_A: partA,
    IBM_QUANTUM_TOKEN_B: '   ',
  });
  assert.equal(missingHalf.token, '');
  assert.equal(missingHalf.configured, false);

  const absent = readIbmEnv({});
  assert.equal(absent.token, '');
  assert.equal(absent.apiVersion, '2026-04-15');
  assert.equal(absent.instanceConfigured, false);
});

test('readIbmEnv prefers a long instance CRN and otherwise joins instance halves', () => {
  const full = 'crn:v1:bluemix:public:quantum-computing:us-east:a/account:instance::';
  const later = 'crn:v1:bluemix:public:quantum-computing:eu-de:a/account:other-instance::';
  const third = 'crn:v1:bluemix:public:quantum-computing:us-east:a/account:third-instance::';
  const partA = '  crn:v1:bluemix:public:quantum-computing:';
  const partB = 'us-east:a/account:from-halves::  ';
  const joined = 'crn:v1:bluemix:public:quantum-computing:us-east:a/account:from-halves::';
  const crnA = ' crn:v1:bluemix:public:quantum-computing:eu-de:';
  const crnB = 'a/account:from-crn-halves:: ';
  const crnJoined = 'crn:v1:bluemix:public:quantum-computing:eu-de:a/account:from-crn-halves::';
  const tokenA = 'ibm-test-half-a-';
  const tokenB = 'ibm-test-half-b';

  const preferred = readIbmEnv({
    QISKIT_IBM_INSTANCE: `  ${full}  `,
    IBM_QUANTUM_CRN: later,
    IBM_QUANTUM_INSTANCE: third,
    QISKIT_IBM_INSTANCE_A: partA,
    QISKIT_IBM_INSTANCE_B: partB,
    IBM_QUANTUM_CRN_A: crnA,
    IBM_QUANTUM_CRN_B: crnB,
    IBM_QUANTUM_REGION: ' us-east ',
    IBM_QUANTUM_API_VERSION: ' 2026-04-15 ',
    IBM_QUANTUM_TOKEN_A: tokenA,
    IBM_QUANTUM_TOKEN_B: tokenB,
  });
  assert.equal(preferred.instance, full);
  assert.equal(preferred.instanceConfigured, true);
  assert.equal(preferred.token, tokenA + tokenB);
  assert.equal(preferred.region, 'us-east');
  assert.equal(preferred.apiVersion, '2026-04-15');

  const fromCrn = readIbmEnv({
    QISKIT_IBM_INSTANCE: 'USE_INSTANCE_HALVES',
    IBM_QUANTUM_CRN: ` ${later} `,
    QISKIT_IBM_INSTANCE_A: partA,
    QISKIT_IBM_INSTANCE_B: partB,
  });
  assert.equal(fromCrn.instance, later);

  const fromInstanceName = readIbmEnv({
    QISKIT_IBM_INSTANCE: 'x'.repeat(39),
    IBM_QUANTUM_CRN: '   ',
    IBM_QUANTUM_INSTANCE: third,
  });
  assert.equal(fromInstanceName.instance, third);

  const exact = readIbmEnv({ IBM_QUANTUM_INSTANCE: 'c'.repeat(40) });
  assert.equal(exact.instance, 'c'.repeat(40));
  const tooShort = readIbmEnv({ IBM_QUANTUM_INSTANCE: 'c'.repeat(39) });
  assert.equal(tooShort.instance, '');
  assert.equal(tooShort.instanceConfigured, false);

  const fromQiskitHalves = readIbmEnv({
    QISKIT_IBM_INSTANCE: 'USE_INSTANCE_HALVES',
    IBM_QUANTUM_CRN: 'x'.repeat(39),
    IBM_QUANTUM_INSTANCE: 1234567890123456789012345678901234567890,
    QISKIT_IBM_INSTANCE_A: partA,
    QISKIT_IBM_INSTANCE_B: partB,
    IBM_QUANTUM_CRN_A: crnA,
    IBM_QUANTUM_CRN_B: crnB,
    IBM_QUANTUM_REGION: 'eu-de',
  });
  assert.equal(fromQiskitHalves.instance, joined);
  assert.equal(fromQiskitHalves.instanceConfigured, true);
  assert.equal(fromQiskitHalves.region, 'eu-de');
  assert.equal(fromQiskitHalves.apiVersion, '2026-04-15');
  assert.equal(fromQiskitHalves.token, '');

  const fromCrnHalves = readIbmEnv({
    QISKIT_IBM_INSTANCE_A: partA,
    QISKIT_IBM_INSTANCE_B: '   ',
    IBM_QUANTUM_CRN_A: crnA,
    IBM_QUANTUM_CRN_B: crnB,
  });
  assert.equal(fromCrnHalves.instance, crnJoined);

  const missingHalf = readIbmEnv({
    QISKIT_IBM_INSTANCE_A: partA,
    IBM_QUANTUM_CRN_A: crnA,
    IBM_QUANTUM_CRN_B: '',
  });
  assert.equal(missingHalf.instance, '');
  assert.equal(missingHalf.instanceConfigured, false);
});

function histogramStoryText(model) {
  return storyFromSource(model);
}
