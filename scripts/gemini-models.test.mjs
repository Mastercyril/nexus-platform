import assert from "node:assert/strict";
import test from "node:test";
import {
  GEMINI_MODEL_FALLBACK,
  geminiKeyFromEnv,
  geminiStatusRetries,
  looksLikeGeminiModel,
  orderedGeminiModels,
} from "../lib/gemini-models.js";

test("fallback order starts with the working flash-lite id", () => {
  assert.deepEqual(orderedGeminiModels(undefined), GEMINI_MODEL_FALLBACK);
  assert.equal(GEMINI_MODEL_FALLBACK[0], "gemini-3.5-flash-lite");
  assert.equal(GEMINI_MODEL_FALLBACK.at(-1), "gemini-2.5-flash-lite");
});

test("a newer model id is tried first, and the retired flash id is not", () => {
  const models = orderedGeminiModels("gemini-3.5-flash");
  assert.equal(models[0], "gemini-3.5-flash");
  assert.equal(models.filter((m) => m === "gemini-3.5-flash-lite").length, 1);
  assert.equal(orderedGeminiModels("gemini-2.5-flash")[0], "gemini-3.5-flash-lite");
  assert.equal(orderedGeminiModels("gemini-2.5-flash").includes("gemini-2.5-flash"), false);
});

test("a non-model GEMINI_MODEL is not used as a model id", () => {
  const filed = "AQ.not-a-model-id-value";
  assert.equal(looksLikeGeminiModel(filed), false);
  const models = orderedGeminiModels(filed);
  assert.equal(models.includes(filed), false);
  assert.equal(models[0], "gemini-3.5-flash-lite");
  assert.equal(geminiKeyFromEnv({ GEMINI_MODEL: filed }), filed);
  assert.equal(geminiKeyFromEnv({ GEMINI_API_KEY: "real-key", GEMINI_MODEL: filed }), "real-key");
  assert.equal(geminiKeyFromEnv({ GEMINI_MODEL: "gemini-3.5-flash-lite" }), "");
});

test("retry statuses skip to the next model", () => {
  for (const status of [400, 403, 404, 429, 500, 502, 503]) {
    assert.equal(geminiStatusRetries(status), true);
  }
  assert.equal(geminiStatusRetries(200), false);
  assert.equal(geminiStatusRetries(401), false);
});
