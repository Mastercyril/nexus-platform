import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { generateStudioImage, generateStudioVideo } from "./media-lane.server.ts";

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;
afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

function quiet() {
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.VERCEL_OIDC_TOKEN;
  delete process.env.XAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_MEDIA_API_KEY;
  delete process.env.CHAMBER_TOKEN;
  delete process.env.PUTER_API_TOKEN;
  delete process.env.PUTER_MEDIA_TOKEN;
}

test("QAI, Fable, chamber, and xAI keys never open the studio lane", async () => {
  quiet();
  process.env.PUTER_API_TOKEN = "test-fable";
  process.env.GEMINI_API_KEY = "test-house";
  process.env.CHAMBER_TOKEN = "test-chamber";
  process.env.XAI_API_KEY = "test-xai";
  let called = 0;
  globalThis.fetch = async () => {
    called += 1;
    return new Response("{}", { status: 500 });
  };
  const image = await generateStudioImage("a balloon");
  const video = await generateStudioVideo("a balloon");
  assert.equal(image.ok, false);
  assert.equal(video.ok, false);
  assert.equal(called, 0);
  assert.match(image.error, /Chat was not called/);
  assert.doesNotMatch(`${image.error} ${video.error}`, /401|402|403|failed to fetch|test-fable|test-house|test-xai/i);
});

test("studio calls only Vercel AI Gateway with AI_GATEWAY_API_KEY", async () => {
  quiet();
  process.env.AI_GATEWAY_API_KEY = "gateway-secret";
  process.env.XAI_API_KEY = "must-not-send";
  const seen: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    seen.push(url);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), "Bearer gateway-secret");
    assert.match(url, /^https:\/\/ai-gateway\.vercel\.sh\//);
    assert.doesNotMatch(url, /api\.x\.ai|generativelanguage|puter\.com/);
    return new Response(
      JSON.stringify({
        choices: [{ message: { images: [{ image_url: { url: "https://example.com/picture.png" } }] } }],
      }),
      { status: 200 },
    );
  };
  const image = await generateStudioImage("  a balloon  ");
  assert.deepEqual(image, {
    ok: true,
    url: "https://example.com/picture.png",
    model: "google/gemini-2.5-flash-image",
    engine: "studio-gateway",
  });
  assert.equal(seen.length, 1);
});

test("Vercel OIDC token starts a video job and does not call QAI", async () => {
  quiet();
  process.env.VERCEL_OIDC_TOKEN = "oidc-secret";
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://ai-gateway.vercel.sh/v4/ai/video-model/start");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer oidc-secret");
    assert.equal(new Headers(init?.headers).get("ai-model-id"), "google/veo-3.1-fast-generate-001");
    return new Response(JSON.stringify({ operation: "job_12345678" }), { status: 200 });
  };
  const video = await generateStudioVideo("a moving balloon");
  assert.deepEqual(video, {
    ok: true,
    pending: true,
    requestId: "job_12345678",
    model: "google/veo-3.1-fast-generate-001",
    engine: "studio-gateway",
  });
});

for (const status of [401, 402, 403]) {
  test(`gateway ${status} stays inside studio and never says the status`, async () => {
    quiet();
    process.env.AI_GATEWAY_API_KEY = "gateway-secret";
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: { message: `gateway-secret status ${status}` } }), { status });
    };
    for (const generate of [generateStudioImage, generateStudioVideo]) {
      const result = await generate("a balloon");
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.match(result.error, /Chat was not called/);
        assert.doesNotMatch(result.error, /401|402|403|failed to fetch|gateway-secret/i);
      }
    }
    assert.equal(calls, 2);
  });
}

test("a network failure does not surface failed to fetch", async () => {
  quiet();
  process.env.AI_GATEWAY_API_KEY = "gateway-secret";
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  const image = await generateStudioImage("a balloon");
  assert.equal(image.ok, false);
  if (!image.ok) {
    assert.match(image.error, /Chat was not called/);
    assert.doesNotMatch(image.error, /failed to fetch|401|402/i);
  }
});

test("blank prompts never call Vercel", async () => {
  quiet();
  process.env.AI_GATEWAY_API_KEY = "gateway-secret";
  globalThis.fetch = async () => {
    assert.fail("unexpected fetch");
  };
  assert.equal((await generateStudioImage(" ")).ok, false);
  assert.equal((await generateStudioVideo(" ")).ok, false);
});
