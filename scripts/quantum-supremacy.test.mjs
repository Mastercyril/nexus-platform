import assert from "node:assert/strict";
import test from "node:test";
import { histogram } from "../public/quantum/composer.js";
import { readQuantumFile, READER_UNAVAILABLE } from "../api/_lib/quantum-read.mjs";
import {
  linearXeb,
  mixNoise,
  parseCircuitFile,
  porterThomas,
  randomCircuit,
  readerFallback,
  runSupremacy,
} from "../public/quantum/supremacy.js";

const BELL = `OPENQASM 2.0;
include "qelib1.inc";
qreg q[2];
creg c[2];
h q[0];
cx q[0],q[1];
measure q -> c;
`;

test("OpenQASM loads a Bell pair into composer ops", () => {
  const circuit = parseCircuitFile("bell.qasm", BELL);
  assert.equal(circuit.n, 2);
  assert.deepEqual(
    circuit.ops.filter((op) => op.gate !== "measure").map((op) => op.gate),
    ["h", "cnot"],
  );
  assert.equal(circuit.ops.find((op) => op.gate === "cnot").control, 0);
});

test("circuit JSON and Qiskit Python load the same gates", () => {
  const json = parseCircuitFile(
    "c.json",
    JSON.stringify({ n: 2, ops: [{ gate: "h", q: 0 }, { gate: "cx", control: 0, q: 1 }] }),
  );
  const py = parseCircuitFile(
    "c.py",
    "from qiskit import QuantumCircuit\nqc = QuantumCircuit(2, 2)\nqc.h(0)\nqc.cx(0, 1)\n",
  );
  assert.equal(json.ops[0].gate, "h");
  assert.equal(py.ops[1].gate, "cnot");
  assert.equal(py.n, 2);
});

test("a circuit past 10 qubits is refused before it runs", () => {
  assert.throws(() => parseCircuitFile("wide.qasm", "OPENQASM 2.0;\nqreg q[12];\nh q[0];\n"), /10/);
});

test("supremacy is deterministic, local, and reports XEB plus SCORE", () => {
  const run = runSupremacy({ n: 4, depth: 3, seed: 13, noise: 0.2 });
  const again = runSupremacy({ n: 4, depth: 3, seed: 13, noise: 0.2 });
  assert.deepEqual(run.ops, again.ops);
  assert.ok(run.ops.some((op) => op.gate === "cz"));
  assert.ok(run.ops.every((op) => op.q < 4 && (op.control == null || op.control < 4 || op.gate !== "cz" || op.control < 4)));
  assert.match(run.note, /Not an IBM Quantum hardware job/);
  assert.ok(Math.abs(run.xebIdeal - (run.porter.purity - 1)) < 1e-6);
  assert.ok(Math.abs(run.xebNoisy - 0.8 * run.xebIdeal) < 1e-6);
  assert.ok(run.xebUniform < run.xebIdeal);
  assert.equal(run.porter.mean, 1);
  assert.equal(run.metrics.denseAmplitudes, 16);
  assert.ok(run.metrics.sparseAmplitudes <= 16);
  assert.ok(run.metrics.denseBytes === 16 * 16);
  assert.ok(["PASS", "HOLD", "FAIL"].includes(run.score.escort));
  assert.equal(run.score.qsam.length, 8);
  const bars = histogram(run.probabilities, 1024);
  assert.equal(bars.reduce((sum, row) => sum + row.count, 0), 1024);
});

test("uniform noise drives Linear XEB to zero and the fallback names no vendor", () => {
  const ideal = [1, 0, 0, 0];
  const noisy = mixNoise(ideal, 1);
  assert.ok(Math.abs(linearXeb(ideal, noisy)) < 1e-9);
  const pt = porterThomas([0.25, 0.25, 0.25, 0.25]);
  assert.equal(pt.purity, 1);
  const note = readerFallback("notes.pdf");
  assert.match(note, /stayed on this device/);
  assert.doesNotMatch(note, /puter|tavus|gemini|claude|gpt|401|402|failed to fetch/i);
});

test("a missing reader key does not surface a status code", async (t) => {
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GEMINI_MEDIA_API_KEY) {
    return t.skip();
  }
  const out = await readQuantumFile({ name: "notes.txt", text: "H on qubit 0." });
  assert.equal(out.ok, false);
  assert.equal(out.error, READER_UNAVAILABLE);
  assert.doesNotMatch(JSON.stringify(out), /401|402|failed to fetch|gemini|puter|tavus/i);
});

test("random circuits stay inside the qubit grid", () => {
  const ops = randomCircuit(6, 4, 7);
  assert.ok(ops.length > 6);
  for (const op of ops) {
    assert.ok(op.q >= 0 && op.q < 6);
    if (op.gate === "cz") assert.ok(op.control >= 0 && op.control < 6 && op.control !== op.q);
  }
});
