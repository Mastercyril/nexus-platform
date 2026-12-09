import assert from "node:assert/strict";
import test from "node:test";
import {
  GEMINI_MODEL_FALLBACK,
  geminiKeyFromEnv,
  geminiStatusRetries,
  looksLikeGeminiModel,
  orderedGeminiModels,
  readableUpstreamError,
  textGenerationConfig,
  userEndedContents,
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

test("GEMINI_MODEL can be a comma-separated fallback list", () => {
  const models = orderedGeminiModels("gemini-3.8-flash, gemini-3.5-flash-lite");
  assert.equal(models[0], "gemini-3.8-flash");
  assert.equal(models[1], "gemini-3.5-flash-lite");
  assert.equal(models.filter((m) => m === "gemini-3.5-flash-lite").length, 1);
  assert.equal(models.includes("gemini-2.5-flash"), false);
});

test("gemini requests omit sampling params and never end on a model turn", () => {
  const config = textGenerationConfig(800);
  assert.deepEqual(config, { maxOutputTokens: 800 });
  assert.equal("temperature" in config, false);
  assert.equal("topP" in config, false);
  assert.equal("top_p" in config, false);
  const contents = userEndedContents([
    { role: "user", parts: [{ text: "Hello" }] },
    { role: "model", parts: [{ text: "Hi" }] },
  ]);
  assert.equal(contents.at(-1).role, "user");
  assert.equal(userEndedContents([]).at(-1).role, "user");
});

test("upstream failures become readable text without a raw status", () => {
  for (const status of [401, 402, 403, 429, 500, 503]) {
    const msg = readableUpstreamError(status, "Gemini backup");
    assert.equal(/\b(401|402|403|429|500|503)\b/.test(msg), false);
    assert.match(msg, /Gemini backup/);
  }
  assert.match(readableUpstreamError(401, "Gemini backup"), /refused the credentials/);
  assert.match(readableUpstreamError(402, "Gemini backup"), /no remaining credit/);
  assert.match(readableUpstreamError(429, "Gemini backup"), /rate-limited/);
});

test("retry statuses skip to the next model", () => {
  for (const status of [400, 403, 404, 429, 500, 502, 503]) {
    assert.equal(geminiStatusRetries(status), true);
  }
  assert.equal(geminiStatusRetries(200), false);
  assert.equal(geminiStatusRetries(401), false);
});
