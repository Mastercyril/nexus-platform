import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { generateStudioImage, generateStudioVideo, pollStudioVideo } from "./media-lane.server.ts";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
let requests: { url: string; body: Record<string, unknown>; headers: Headers }[];

beforeEach(() => {
  requests = [];
  for (const name of ["GEMINI_MEDIA_API_KEY", "AI_GATEWAY_API_KEY", "XAI_API_KEY", "CHAMBER_TOKEN"]) delete process.env[name];
  // These house credentials must never authorize Studio requests.
  process.env.GEMINI_API_KEY = "test-house-gemini";
  process.env.CHAMBER_TOKEN = "test-house-token";
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
});

function respond(responses: { body?: unknown; status?: number; throws?: boolean }[]) {
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), body: JSON.parse(String(init?.body || "{}")), headers: new Headers(init?.headers) });
    const response = responses.shift();
    assert.ok(response, "Unexpected request (including any QAI fallback)");
    if (response.throws) throw new TypeError("Failed to fetch");
    return Response.json(response.body ?? {}, { status: response.status ?? 200 });
  };
}

test("Studio with only house credentials makes no provider requests", async () => {
  respond([]);
  assert.equal((await generateStudioImage("a balloon")).ok, false);
  assert.equal((await generateStudioVideo("a balloon")).ok, false);
  assert.equal(requests.length, 0);
});

test("Hydrogen images use only the explicit Gateway key", async () => {
  process.env.AI_GATEWAY_API_KEY = "test-studio-gateway";
  respond([{ body: { data: [{ url: "https://example.com/image.png" }] } }]);
  const image = await generateStudioImage("a balloon");
  assert.ok(image.ok);
  assert.equal(image.url, "https://example.com/image.png");
  assert.equal(requests[0].headers.get("authorization"), "Bearer test-studio-gateway");
  assert.equal(requests[0].body.model, "spacexai/grok-imagine-image");
  assert.equal(requests.length, 1);
});

test("Gateway operation survives start → pending → completion on Gateway, not xAI", async () => {
  process.env.AI_GATEWAY_API_KEY = "test-studio-gateway";
  const operation = { gatewayJobId: "job_test12345" };
  respond([
    { body: { operation } },
    { body: { status: "pending" } },
    { body: { status: "completed", videos: [{ type: "url", url: "https://example.com/clip.mp4", mediaType: "video/mp4" }] } },
  ]);
  const start = await generateStudioVideo("a balloon");
  assert.ok(start.ok && start.pending);
  assert.equal(typeof start.requestId, "string");
  const pending = await pollStudioVideo(start.requestId);
  assert.ok(pending.ok && pending.pending);
  const done = await pollStudioVideo(start.requestId);
  assert.ok(done.ok && !done.pending);
  assert.equal(done.url, "https://example.com/clip.mp4");
  assert.equal(requests.length, 3);
  assert.match(requests[0].url, /\/video-model\/start$/);
  assert.ok(requests[0].headers.has("idempotency-key"));
  for (const request of requests.slice(1)) {
    assert.match(request.url, /^https:\/\/ai-gateway.vercel.sh\/v4\/ai\/video-model\/status$/);
    assert.deepEqual(request.body.operation, operation);
  }
});

for (const status of [401, 402, 403, 429, 500]) {
  test(`Studio handles HTTP ${status} without invoking QAI or leaking credentials`, async () => {
    process.env.AI_GATEWAY_API_KEY = "test-studio-gateway";
    respond([{ status, body: { error: { message: "test-studio-gateway" } } }]);
    const result = await generateStudioVideo("a balloon");
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.error, /QAI chat was not called/);
      assert.doesNotMatch(result.error, /test-studio-gateway/);
    }
    assert.equal(requests.length, 1, "No billable retry or chat fallback");
  });
}

test("Network failure stays a Studio result, not an unhandled fetch error", async () => {
  process.env.AI_GATEWAY_API_KEY = "test-studio-gateway";
  respond([{ throws: true }]);
  const result = await generateStudioVideo("a balloon");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /QAI chat was not called/);
  assert.equal(requests.length, 1);
});

test("Dedicated Gemini media key works without consuming the house key", async () => {
  process.env.GEMINI_MEDIA_API_KEY = "test-studio-gemini";
  respond([{ body: { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "aGVsbG8=" } }] } }] } }]);
  const image = await generateStudioImage("a balloon");
  assert.ok(image.ok);
  assert.match(image.url, /^data:image\/png;base64,/);
  assert.match(requests[0].url, /test-studio-gemini/);
  assert.doesNotMatch(requests[0].url, /test-house-gemini/);
});

test("Invalid clip references fail before fetching", async () => {
  respond([]);
  assert.equal((await pollStudioVideo("../bad")).ok, false);
  assert.equal(requests.length, 0);
});
