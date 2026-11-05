import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CODEX_G,
  DEFAULT_QSAM_BITS,
  RTC_PROTOCOL,
  bellGates,
  codexGates,
  qsamBitGates,
  qsamKernel12Gates,
  qsamWeightedTheta,
  cAbs2,
  circuitTemplates,
  displayScores,
  evolve,
  executeCircuit,
  ghzGates,
  makeSupremacy,
  qsamGates,
  qsamRy,
  qsamRz,
  readAmplitude,
  ryGate,
  rzGate,
} from '../quantum-calculator/src/engine.ts';

const BELL = bellGates();

test('Bell state is |00> and |11> with about 1 bit of entropy', () => {
  const shots = 4000;
  const result = executeCircuit(2, BELL, shots);
  assert.equal(result.isSparse, false);
  assert.equal(result.nQubits, 2);
  assert.equal(result.activeStates, 2);
  assert.ok(Math.abs(result.probabilities['00'] - 0.5) < 1e-9);
  assert.ok(Math.abs(result.probabilities['11'] - 0.5) < 1e-9);
  assert.equal(result.probabilities['01'] ?? 0, 0);
  assert.equal(result.probabilities['10'] ?? 0, 0);
  assert.equal((result.counts['01'] ?? 0) + (result.counts['10'] ?? 0), 0);
  const zeros = result.counts['00'] ?? 0;
  const ones = result.counts['11'] ?? 0;
  assert.equal(zeros + ones, shots);
  assert.ok(zeros / shots > 0.4 && zeros / shots < 0.6, `00 fraction ${zeros / shots}`);
  assert.ok(ones / shots > 0.4 && ones / shots < 0.6, `11 fraction ${ones / shots}`);
  assert.ok(Math.abs(result.vonNeumannEntropy - 1) < 1e-9);
  assert.equal(typeof result.executionTimeMs, 'number');
  assert.ok(result.executionTimeMs >= 0);
});

test('GHZ-4 is supported on |0000> and |1111>', () => {
  const result = executeCircuit(4, ghzGates(4), 2000);
  assert.equal(result.isSparse, false);
  assert.equal(result.activeStates, 2);
  assert.ok(Math.abs(result.probabilities['0000'] - 0.5) < 1e-9);
  assert.ok(Math.abs(result.probabilities['1111'] - 0.5) < 1e-9);
  assert.equal((result.counts['0000'] ?? 0) + (result.counts['1111'] ?? 0), 2000);
  assert.ok(Math.abs(result.vonNeumannEntropy - 1) < 1e-9);
});

test('sparse GHZ above 16 qubits keeps two amplitudes and does not allocate 2^n', () => {
  for (const n of [20, 50]) {
    const state = evolve(n, ghzGates(n));
    assert.equal(state.kind, 'sparse');
    assert.equal(state.amp.size, 2);
    assert.equal(state.amp.has(0n), true);
    assert.equal(state.amp.has((1n << BigInt(n)) - 1n), true);
    const result = executeCircuit(n, ghzGates(n), 100);
    assert.equal(result.isSparse, true);
    assert.equal(result.nQubits, n);
    assert.equal(result.activeStates, 2);
    const zeros = '0'.repeat(n);
    const ones = '1'.repeat(n);
    assert.ok(Math.abs(result.probabilities[zeros] - 0.5) < 1e-9);
    assert.ok(Math.abs(result.probabilities[ones] - 0.5) < 1e-9);
    assert.equal((result.counts[zeros] ?? 0) + (result.counts[ones] ?? 0), 100);
    assert.ok(result.executionTimeMs < 5000);
  }
});

test('Ry(θ) and Rz(φ) use half-angle trig and change the state', () => {
  const ry = ryGate(Math.PI / 2);
  assert.ok(Math.abs(ry[0][0].re - Math.cos(Math.PI / 4)) < 1e-12);
  assert.ok(Math.abs(ry[1][0].re - Math.sin(Math.PI / 4)) < 1e-12);
  assert.ok(Math.abs(ry[0][1].re - -Math.sin(Math.PI / 4)) < 1e-12);

  const rz = rzGate(Math.PI);
  assert.ok(Math.abs(rz[0][0].re - Math.cos(-Math.PI / 2)) < 1e-12);
  assert.ok(Math.abs(rz[0][0].im - Math.sin(-Math.PI / 2)) < 1e-12);
  assert.ok(Math.abs(rz[1][1].re - Math.cos(Math.PI / 2)) < 1e-12);
  assert.ok(Math.abs(rz[1][1].im - Math.sin(Math.PI / 2)) < 1e-12);

  const before = readAmplitude(evolve(1, []), 0);
  const afterRz = readAmplitude(evolve(1, [{ name: 'Rz', qubits: [0], phi: Math.PI }]), 0);
  assert.ok(Math.abs(before.re - afterRz.re) > 1e-6 || Math.abs(before.im - afterRz.im) > 1e-6);
  assert.ok(Math.abs(cAbs2(afterRz) - 1) < 1e-12);

  const flipped = executeCircuit(1, [{ name: 'Ry', qubits: [0], theta: Math.PI }], 32);
  assert.ok(Math.abs((flipped.probabilities['1'] ?? 0) - 1) < 1e-12);
  assert.equal(flipped.counts['1'], 32);

  const split = executeCircuit(17, [{ name: 'Ry', qubits: [0], theta: Math.PI / 2 }], 400);
  assert.equal(split.isSparse, true);
  assert.equal(split.activeStates, 2);
  assert.ok(Math.abs(split.probabilities['1' + '0'.repeat(16)] - 0.5) < 1e-9);
  assert.ok(Math.abs(split.probabilities['0'.repeat(17)] - 0.5) < 1e-9);
});

test('CACP applies phase π/3 and CPAR matches Ry(π/5)', () => {
  const phased = readAmplitude(evolve(1, [{ name: 'X', qubits: [0] }, { name: 'CACP', qubits: [0] }]), 1);
  assert.ok(Math.abs(phased.re - Math.cos(Math.PI / 3)) < 1e-12);
  assert.ok(Math.abs(phased.im - Math.sin(Math.PI / 3)) < 1e-12);
  const custom = readAmplitude(evolve(1, [{ name: 'CPAR', qubits: [0] }]), 1);
  const rotation = readAmplitude(evolve(1, [{ name: 'Ry', qubits: [0], theta: Math.PI / 5 }]), 1);
  assert.ok(Math.abs(custom.re - rotation.re) < 1e-12);
  assert.ok(Math.abs(custom.im - rotation.im) < 1e-12);
  const aqbb = evolve(1, [{ name: 'AQBB', qubits: [0] }]);
  assert.ok(cAbs2(readAmplitude(aqbb, 1)) > 0.01);
});

test('makeSupremacy builds after using cycle.length, including Cryptanalysis 250', () => {
  const layer = makeSupremacy(4, 1);
  assert.deepEqual(layer.map((gate) => gate.name), ['H', 'T', 'CX', 'Ry']);
  assert.deepEqual(layer[2].qubits, [2, 3]);
  const wide = makeSupremacy(250, 4);
  assert.equal(wide.length, 1000);
  assert.ok(wide.every((gate) => typeof gate.name === 'string' && gate.qubits.length >= 1));
  const runnable = executeCircuit(6, makeSupremacy(6, 2), 50);
  assert.equal(runnable.isSparse, false);
  assert.ok(runnable.activeStates >= 1);
  assert.equal(runnable.shots, 50);
});

test('QSAM templates keep the stated angles, CX ladder, and CACP prefix', () => {
  const gates = qsamGates(12);
  const firstRy = gates.find((gate) => gate.name === 'Ry' && gate.qubits[0] === 0);
  const firstRz = gates.find((gate) => gate.name === 'Rz' && gate.qubits[0] === 0);
  assert.ok(firstRy && firstRz);
  assert.ok(Math.abs(firstRy.theta - qsamRy(0)) < 1e-12);
  assert.ok(Math.abs(firstRz.phi - qsamRz(0)) < 1e-12);
  assert.ok(Math.abs(qsamRy(0) - (0.7 * Math.PI) / 2 ** 1.5) < 1e-12);
  assert.ok(Math.abs(qsamRz(3) - ((3 + 1) * 0.5 * Math.PI) / 4) < 1e-12);
  const cx = gates.filter((gate) => gate.name === 'CX');
  assert.equal(cx.length, 11);
  assert.deepEqual(cx[0].qubits, [0, 1]);
  assert.deepEqual(cx[10].qubits, [10, 11]);
  assert.equal(gates.filter((gate) => gate.name === 'CACP').length, 6);
  const qsam20 = circuitTemplates().find((template) => template.name === 'QSAM-20');
  assert.ok(qsam20);
  assert.equal(qsam20.nQubits, 20);
  assert.equal(qsam20.gates.filter((gate) => gate.name === 'CACP').length, 6);
});

test('display scores stay constants and formulas, and named templates exist', () => {
  const result = executeCircuit(2, BELL, 1);
  const scores = displayScores(2);
  assert.equal(result.escortSuppression, 348);
  assert.equal(result.scoreFidelity, 98.5);
  assert.equal(result.scoreDepthReduction, 48);
  assert.equal(result.chamberScore, 99.9);
  assert.equal(result.chshS, 2.78);
  assert.equal(result.nEffective, scores.nEffective);
  assert.equal(result.nEffective, Math.round(2 * 1.76));
  assert.equal(result.quantumAdvantage, scores.quantumAdvantage);
  assert.equal(result.quantumAdvantage, Math.min(1000, 1.85 ** (2 / 10)));
  const names = circuitTemplates().map((template) => template.name);
  for (const name of ['Bell State', 'CHSH Test', 'GHZ-50', 'GHZ-150', 'GHZ-250', 'QSAM-12', 'QSAM-20', 'Supremacy 50', 'Cryptanalysis 250']) {
    assert.ok(names.includes(name), name);
  }
  const crypto = circuitTemplates().find((template) => template.id === 'cryptanalysis-250');
  assert.equal(crypto.gates.length, makeSupremacy(250, 4).length);
});

test('QSAM kernel, QSAM bits, and Codex reuse the existing angle formulas', () => {
  assert.equal(RTC_PROTOCOL, null);
  const bits = DEFAULT_QSAM_BITS;
  assert.equal(bits, '10110010');
  const kernel = qsamKernel12Gates(bits);
  assert.equal(kernel.length, 12);
  assert.equal(kernel[0].name, 'Ry');
  assert.ok(Math.abs(kernel[0].theta - qsamWeightedTheta(1, 0, bits.length)) < 1e-12);
  assert.ok(Math.abs(kernel[1].theta - qsamWeightedTheta(0, 1, bits.length)) < 1e-12);
  const weighted = qsamBitGates(bits);
  assert.equal(weighted.length, 8);
  assert.ok(Math.abs(weighted[0].theta - kernel[0].theta) < 1e-12);
  const hand = (Math.PI / 2) * 1 + (Math.PI / 8) * (1 / ((1 / 8) ** 2 + 0.1));
  assert.ok(Math.abs(weighted[0].theta - hand) < 1e-12);
  const codex = codexGates(bits);
  assert.equal(codex.length, 8);
  assert.ok(Math.abs(codex[0].theta - (Math.PI / 2 + CODEX_G * Math.PI / 8)) < 1e-12);
  assert.ok(Math.abs(codex[1].theta - (CODEX_G * Math.PI / 8)) < 1e-12);
  const names = circuitTemplates().map((template) => template.name);
  for (const name of ['QSAM kernel 12', 'QSAM bits', 'Codex 8', 'Chamber locals']) assert.ok(names.includes(name), name);
});
