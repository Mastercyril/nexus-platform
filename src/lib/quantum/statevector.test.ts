import assert from "node:assert/strict";
import test from "node:test";
import { calculatorBrief, isCalculatorQuestion } from "./chat-hook.js";
import { bellCircuit, ghzCircuit, hadamardCircuit, parseCircuit, simulate, simulateCircuit } from "./statevector.ts";

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
}

test("Bell gives 50/50 on 00 and 11", () => {
  const { probabilities } = simulate(2, bellCircuit().ops);
  near(probabilities[0], 0.5);
  near(probabilities[3], 0.5);
  near(probabilities[1], 0);
  near(probabilities[2], 0);
  const shown = simulateCircuit(bellCircuit());
  assert.equal(shown.counts.find((row) => row.bit === "00")?.count, 512);
  assert.equal(shown.counts.find((row) => row.bit === "11")?.count, 512);
});

test("GHZ(3) gives 000 and 111", () => {
  const { probabilities } = simulate(3, ghzCircuit(3).ops);
  near(probabilities[0], 0.5);
  near(probabilities[7], 0.5);
  const rest = probabilities.reduce((sum, p, i) => (i === 0 || i === 7 ? sum : sum + p), 0);
  near(rest, 0);
});

test("H on one qubit gives 50/50", () => {
  const { probabilities } = simulate(1, hadamardCircuit().ops);
  near(probabilities[0], 0.5);
  near(probabilities[1], 0.5);
});

test("OpenQASM and JSON gate lists entangle", () => {
  const fromQasm = parseCircuit('OPENQASM 2.0;\nqreg q[2];\nh q[0];\ncx q[0],q[1];\n');
  assert.ok(fromQasm);
  const qasmProbs = simulate(fromQasm.n, fromQasm.ops).probabilities;
  near(qasmProbs[0], 0.5);
  near(qasmProbs[3], 0.5);
  const fromJson = parseCircuit('[{"gate":"h","q":0},{"gate":"cnot","control":0,"q":1}]');
  assert.ok(fromJson);
  const jsonProbs = simulate(fromJson.n, fromJson.ops).probabilities;
  near(jsonProbs[0], 0.5);
  near(jsonProbs[3], 0.5);
});

test("a Bell question is not an empty brief", () => {
  const asked = "build a Bell state and give me the probabilities";
  assert.equal(isCalculatorQuestion(asked), true);
  const brief = calculatorBrief(asked);
  assert.match(brief, /STATEVECTOR SIMULATION/);
  assert.match(brief, /00 0\.500000/);
  assert.match(brief, /11 0\.500000/);
  assert.match(brief, /cx q\[0\],q\[1\]/);
  assert.equal(calculatorBrief("What is 13th Chamber?"), "");
});
