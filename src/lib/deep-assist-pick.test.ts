import assert from "node:assert/strict";
import test from "node:test";
import { assistSteps, isRejectedModel, modelsFromSource, pickAssist, serverDeepOrder } from "./deep-assist-pick.ts";

const GENESIS = `<select id="aiEngineSelect">
  <option value="gpt-5-nano">fast</option>
  <option value="gpt-4o-mini">mini</option>
  <option value="claude-sonnet-4">reason</option>
  <option value="google/gemini-2.5-flash">flash</option>
  <option value="grok-beta">voice</option>
</select>`;
const ARGON = `const toolNames = { argon_delegate: 'Delegate', argon_code: 'Code', argon_reason: 'Reason', argon_research: 'Research', argon_compress: 'Compress' };`;

test("catalog text from the chamber pages yields models and tools", () => {
  const genesis = modelsFromSource(GENESIS);
  assert.deepEqual(genesis.models.slice(0, 5), ["gpt-5-nano", "gpt-4o-mini", "claude-sonnet-4", "google/gemini-2.5-flash", "grok-beta"]);
  const desk = modelsFromSource(ARGON);
  assert.ok(desk.tools.includes("argon_code"));
  assert.ok(desk.tools.includes("argon_research"));
});

test("server deep mode ends on QAI2 then the backup lane", () => {
  assert.deepEqual(serverDeepOrder(), ["puter", "argon", "qai2", "gemini"]);
  const research = assistSteps("Research the Q-token papers and compare them");
  assert.equal(research.pick.label, "Chamber Research");
  assert.equal(research.steps.at(-2)?.via, "qai2");
  assert.equal(research.steps.at(-1)?.via, "gemini");
  assert.equal(research.steps[0]?.via, "puter");
});

test("code and research prompts use different chamber modes", () => {
  const code = pickAssist("Write a Python function to reverse a string");
  assert.equal(code.kind, "code");
  assert.equal(code.label, "Chamber Code");
  assert.equal(code.models[0], "claude-sonnet-4");

  const research = pickAssist("Research the latest quantum papers and cite sources");
  assert.equal(research.label, "Chamber Research");
  assert.notEqual(code.label, research.label);

  const logic = pickAssist("Solve 2x + 6 = 20");
  assert.equal(logic.label, "Chamber Logic");

  const vision = pickAssist("What is in this photo?", { hasImage: true });
  assert.equal(vision.label, "Chamber Vision");
  assert.equal(vision.models[0], "gpt-4o-mini");
});

test("a rejected model id is not the end of the route", () => {
  assert.equal(isRejectedModel("model is not available"), true);
  assert.equal(isRejectedModel("Deep Research is temporarily unavailable"), false);
  const code = assistSteps("debug this stack trace");
  assert.ok(code.steps.filter((step) => step.via === "puter").length > 1);
  assert.equal(code.steps.at(-2)?.via, "qai2");
  assert.equal(code.steps.at(-1)?.via, "gemini");
});
