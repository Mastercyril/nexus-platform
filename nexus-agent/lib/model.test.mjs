import assert from "node:assert/strict";
import test from "node:test";
import { complete, geminiModel, geminiRequestBody, qai2Attempts, qai2Bases, GEMINI_BACKUP_MODEL } from "./model.mjs";

const messages = [
  { role: "system", content: "Be brief." },
  { role: "user", content: "Hello" },
];

test("Gemini backup body has no temperature and defaults to gemini-3.5-flash-lite", () => {
  const body = geminiRequestBody(messages);
  assert.equal("temperature" in body, false);
  assert.deepEqual(body.generationConfig, { maxOutputTokens: 2048 });
  assert.equal(JSON.stringify(body).includes("temperature"), false);
  assert.equal(geminiModel({}), GEMINI_BACKUP_MODEL);
  assert.equal(geminiModel({ GEMINI_MODEL: "gemini-2.5-flash" }), GEMINI_BACKUP_MODEL);
  assert.equal(geminiModel({ GEMINI_MODEL: "not-a-model sk-secret" }), GEMINI_BACKUP_MODEL);
  assert.equal(geminiModel({ GEMINI_MODEL: "gemini-3.5-flash-lite" }), "gemini-3.5-flash-lite");
});

test("QAI2 host order prefers OLLAMA_HOST then QAI2_BASE", () => {
  assert.deepEqual(qai2Bases({}), ["https://mastercyril--qai-service-ollamamultiserver-serve.modal.run"]);
  assert.deepEqual(qai2Bases({ OLLAMA_HOST: "https://ollama.example/", QAI2_BASE: "https://qai.example" }), [
    "https://ollama.example",
    "https://qai.example",
  ]);
  const attempt = qai2Attempts("https://ollama.example", "josephdougherty483/qai2", messages)[0];
  assert.equal(attempt.url, "https://ollama.example/api/chat");
  assert.equal(JSON.stringify(attempt.body).includes("temperature"), false);
  assert.equal(attempt.body.model, "josephdougherty483/qai2");
});

test("QAI2 answer wins and Gemini is not called", async () => {
  const urls = [];
  const result = await complete(messages, {
    env: { OLLAMA_HOST: "https://ollama.example", GEMINI_API_KEY: "gemini-key" },
    fetch: async (url) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ message: { content: "from qai2" } }), { status: 200 });
    },
  });
  assert.equal(result.engine, "qai2");
  assert.equal(result.model, "josephdougherty483/qai2");
  assert.equal(result.text, "from qai2");
  assert.equal(urls.length, 1);
  assert.equal(urls[0], "https://ollama.example/api/chat");
});

test("Gemini is the only backup and its request omits temperature", async () => {
  const urls = [];
  const result = await complete(messages, {
    env: {
      OLLAMA_HOST: "https://ollama.example",
      GEMINI_API_KEY: "super-secret-key",
    },
    fetch: async (url, init) => {
      urls.push(String(url));
      if (String(url).includes("generativelanguage.googleapis.com")) {
        const body = JSON.parse(init.body);
        assert.equal(JSON.stringify(body).includes("temperature"), false);
        assert.equal(body.generationConfig.temperature, undefined);
        assert.ok(String(url).includes("models/gemini-3.5-flash-lite:"));
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "from gemini" }] } }] }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ error: "down" }), { status: 500 });
    },
  });
  assert.equal(result.engine, "gemini");
  assert.equal(result.model, "gemini-3.5-flash-lite");
  assert.equal(result.text, "from gemini");
  assert.equal(urls[0], "https://ollama.example/api/chat");
  assert.equal(urls[1], "https://ollama.example/v1/chat/completions");
  assert.equal(urls.length, 3);
});

test("errors do not include hosts or keys", async () => {
  await assert.rejects(
    () =>
      complete(messages, {
        env: { OLLAMA_HOST: "https://secret-host.example", GEMINI_API_KEY: "super-secret-key" },
        fetch: async () => {
          throw new Error("https://secret-host.example/api/chat?key=super-secret-key failed");
        },
      }),
    (err) => {
      assert.match(err.message, /Gemini backup did not answer/);
      assert.equal(err.message.includes("secret-host"), false);
      assert.equal(err.message.includes("super-secret-key"), false);
      return true;
    },
  );
});
