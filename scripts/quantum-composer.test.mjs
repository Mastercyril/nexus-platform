import assert from "node:assert/strict";
import test from "node:test";
import { histogram, scorePath, simulate, toOpenQASM, toQiskit } from "../public/quantum/composer.js";

test("X flips |0> to |1>", () => {
  const out = simulate(1, [{ gate: "x", q: 0 }]);
  assert.ok(out.probabilities[1] > 0.999);
  assert.ok(out.probabilities[0] < 0.001);
});

test("Bell pair from H and CNOT", () => {
  const out = simulate(2, [
    { gate: "h", q: 0 },
    { gate: "cnot", control: 0, q: 1 },
  ]);
  assert.ok(Math.abs(out.probabilities[0] - 0.5) < 1e-9);
  assert.ok(Math.abs(out.probabilities[3] - 0.5) < 1e-9);
  assert.ok(out.probabilities[1] < 1e-9);
  const bars = histogram(out.probabilities, 1024);
  assert.equal(bars[0].count + bars[1].count, 1024);
});

test("rejects more than 10 qubits and exports QASM plus Qiskit", () => {
  assert.throws(() => simulate(11, []), /10/);
  const ops = [
    { gate: "h", q: 0 },
    { gate: "rx", q: 1, theta: Math.PI / 2 },
    { gate: "cz", control: 0, q: 1 },
    { gate: "measure", q: 0 },
  ];
  const qasm = toOpenQASM(2, ops);
  assert.match(qasm, /OPENQASM 2\.0/);
  assert.match(qasm, /NOT A LIVE IBM JOB/);
  assert.match(qasm, /h q\[0\]/);
  assert.match(qasm, /cz q\[0\],q\[1\]/);
  const py = toQiskit(2, ops);
  assert.match(py, /QuantumCircuit\(2, 2\)/);
  assert.match(py, /qc\.h\(0\)/);
  assert.match(py, /qc\.rx\(/);
  const scored = scorePath(simulate(1, [{ gate: "h", q: 0 }]).probabilities);
  assert.ok(["PASS", "HOLD", "FAIL"].includes(scored.escort));
  assert.equal(scored.qsam.length, 8);
  assert.match(scored.formula, /QAS/);
});
