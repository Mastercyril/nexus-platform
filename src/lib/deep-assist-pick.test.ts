import assert from "node:assert/strict";
import test from "node:test";
import { assistSteps, isRejectedModel, pickAssist, serverDeepOrder } from "./deep-assist-pick.ts";

test("server deep mode falls back Argon, then QAI2, then Gemini", () => {
  assert.deepEqual(serverDeepOrder(), ["argon", "qai2", "gemini"]);
  const research = assistSteps("Research the Q-token papers and compare them");
  assert.equal(research.pick.kind, "research");
  assert.deepEqual(
    research.steps.map((step) => step.via),
    ["argon", "qai2", "gemini"],
  );
});

test("deep assist picks live model ids and keeps a safe fallback", () => {
  const chat = pickAssist("What's up");
  assert.equal(chat.kind, "chat");
  assert.equal(chat.models[0], "gemini-3.8-flash");
  assert.equal(chat.models.at(-1), "google:google/gemini-3.5-flash-lite");

  const code = pickAssist("Write a Python function to reverse a string");
  assert.equal(code.kind, "code");
  assert.equal(code.models[0], "gpt-6.1-sol");
  assert.ok(code.models.includes("moonshotai:moonshotai/kimi-k2.7-code"));

  const logic = pickAssist("Solve 2x + 6 = 20");
  assert.equal(logic.kind, "logic");
  assert.equal(logic.models[0], "claude-opus-5");

  const vision = pickAssist("What is in this photo?", { hasImage: true });
  assert.equal(vision.kind, "vision");
  assert.equal(vision.models[0], "google:google/gemini-3.8-flash");
  assert.ok(vision.models.length > 1);
});

test("a rejected model id is not the end of the route", () => {
  assert.equal(isRejectedModel("model gemini-2.5-flash is not available"), true);
  assert.equal(isRejectedModel("unknown model"), true);
  assert.equal(isRejectedModel("Deep Research is temporarily unavailable"), false);
  const code = assistSteps("debug this stack trace");
  const puter = code.steps.filter((step) => step.via === "puter");
  assert.ok(puter.length > 1);
  assert.equal(code.steps.at(-2)?.via, "qai2");
  assert.equal(code.steps.at(-1)?.via, "gemini");
});
