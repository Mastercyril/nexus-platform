import assert from "node:assert/strict";
import test from "node:test";
import { calculatorBrief, isCalculatorQuestion } from "./chat-hook.js";
import { analyze, decode, encodeToken, ibmRequested, runLocal, toQASM, tryMath } from "./codex.js";
import { STUDIO_MODELS, studioGenerationConfig } from "../studio/gemini-body.js";

test("QSAM is 32 bits and the circuit has 32 qubits", () => {
  const encoded = encodeToken("QSAM", 0.5);
  assert.equal(encoded.bitCount, 32);
  assert.equal(encoded.qubitCount, 32);
  assert.equal(encoded.qbits.length, 32);
  const qasm = toQASM(encoded);
  assert.match(qasm, /qreg q\[32\]/);
  assert.match(qasm, /creg c\[32\]/);
  assert.equal(qasm.split("\n").filter((line) => line.startsWith("ry(")).length, 32);
  assert.equal(qasm.includes("qreg q[4]"), false);
  assert.equal(decode(encoded), "QSAM");
});

test("metrics name formula and simulation separately", () => {
  const encoded = encodeToken("QSAM", 0.5);
  const analysis = analyze(encoded);
  assert.equal(analysis.speedup.source, "formula");
  assert.match(analysis.speedup.note, /Not a measured runtime/);
  assert.equal(analysis.chsh.source, "simulation");
  assert.ok(analysis.chsh.S <= 2.001);
  assert.equal(analysis.chsh.violation, false);
  assert.equal(analysis.formulaClaims.legacyChshS.source, "formula");
  assert.equal(analysis.formulaClaims.legacyChshS.value, 2.781);
  assert.notEqual(analysis.chsh.S, 2.781);
  assert.equal(analysis.fidelity.source, "simulation");
  assert.ok(analysis.fidelity.value > 0.999);
  assert.equal(analysis.errorSuppression.source, "not-simulated");
  assert.equal(analysis.errorSuppression.value, null);
  const report = runLocal({ input: "QSAM", grav: 0.5, mode: "token" }).report;
  assert.match(report, /FORMULA, NOT A SIMULATION/);
  assert.match(report, /Qubits: 32/);
});

test("classical bits land on the poles", () => {
  const encoded = encodeToken("QSAM", 0);
  const excited = encoded.qbits.find((q) => q.bit === 1);
  const ground = encoded.qbits.find((q) => q.bit === 0);
  assert.ok(excited);
  assert.ok(ground);
  assert.ok(Math.abs(excited.alpha) < 1e-9);
  assert.ok(Math.abs(excited.beta - 1) < 1e-9);
  assert.ok(Math.abs(ground.beta) < 1e-9);
  assert.equal(toQASM(encoded).includes("qreg q[32]"), true);
});

test("local op does not call IBM", () => {
  const out = runLocal({ input: "QSAM", mode: "qasm", grav: 0.5 });
  assert.equal(out.ok, true);
  assert.equal(out.ibm, false);
  assert.equal(out.calledIbm, false);
  assert.equal(out.qubitCount, 32);
  assert.match(out.report, /qubits 32 = bits 32/);
  assert.equal(ibmRequested(undefined), false);
  assert.equal(ibmRequested("1"), true);
  assert.equal(ibmRequested(true), true);
});

test("math and quantum questions carry real calculator output", () => {
  assert.equal(isCalculatorQuestion("What is 13th Chamber?"), false);
  assert.equal(isCalculatorQuestion("Solve 2x + 6 = 20"), true);
  const solved = tryMath("Solve 2x + 6 = 20");
  assert.equal(solved?.result, 7);
  assert.equal(tryMath("2 + 2")?.result, 4);
  const brief = calculatorBrief("encode QSAM");
  assert.match(brief, /qreg q\[32\]|Qubits: 32/);
  assert.equal(calculatorBrief("Write a Python function to reverse a string"), "");
});

test("studio Gemini config sends thinking_level and never temperature", () => {
  assert.deepEqual(STUDIO_MODELS, ["gemini-4-hydrogen", "gemini-3.5-flash-lite"]);
  const hydrogen = studioGenerationConfig("gemini-4-hydrogen", 1024);
  assert.equal(hydrogen.thinking_level, "LOW");
  assert.equal(hydrogen.maxOutputTokens, 1024);
  const hydrogenRecord = hydrogen as Record<string, unknown>;
  assert.equal(hydrogenRecord.temperature, undefined);
  assert.equal(hydrogenRecord.topP, undefined);
  const lite = studioGenerationConfig("gemini-3.5-flash-lite", 512);
  assert.equal(lite.thinking_level, undefined);
  const liteRecord = lite as Record<string, unknown>;
  assert.equal(liteRecord.temperature, undefined);
  assert.equal(lite.maxOutputTokens, 512);
});
