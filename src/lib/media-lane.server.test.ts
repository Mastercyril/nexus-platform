import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { generateStudioImage, generateStudioVideo } from "./media-lane.server.ts";

const env = { ...process.env };
const originalFetch = globalThis.fetch;
afterEach(() => { process.env = { ...env }; globalThis.fetch = originalFetch; });

function configure() {
  for (const key of ["ASTRA_BEARER", "ASTRA_TOKEN", "ASTRA_MCP_TOKEN", "PUTER_ASTRA_TOKEN", "PUTER_API_TOKEN", "PUTER_MEDIA_TOKEN"]) delete process.env[key];
  process.env.ASTRA_BEARER = "test-astra-bearer";
  process.env.ASTRA_MCP_URL = "https://astra.example/mcp/";
  process.env.PUTER_API_TOKEN = "test-puter-secret";
  process.env.GEMINI_API_KEY = "must-not-use-gemini";
  process.env.CHAMBER_TOKEN = "must-not-use-qai";
  process.env.AI_GATEWAY_API_KEY = "must-not-use-gateway";
}

function mockServices(options: { kind?: "image" | "video"; url?: string; error?: object; brief?: string; astraError?: boolean } = {}) {
  const calls: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (url === "https://astra.example/mcp/") {
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-astra-bearer");
      assert.doesNotMatch(JSON.stringify(body), /test-puter-secret/);
      if (init?.method === "GET") return new Response(null, { status: 405 });
      if (body.method === "initialize") return Response.json({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "astra-test", version: "1.0.0" } } });
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      assert.equal(body.method, "tools/call");
      assert.equal(body.params.name, "astra_chat");
      calls.push("astra");
      return Response.json({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: options.brief ?? "A cinematic red balloon above a lake" }], isError: options.astraError || false } });
    }
    assert.equal(url, "https://api.puter.com/drivers/call");
    assert.equal(body.auth_token, "test-puter-secret");
    assert.doesNotMatch(JSON.stringify(body), /test-astra-bearer|must-not-use/);
    assert.equal(body.args.prompt, "A cinematic red balloon above a lake");
    assert.equal(body.interface, options.kind === "video" ? "puter-video-generation" : "puter-image-generation");
    assert.equal(body.args.test_mode, undefined);
    assert.equal(body.args.model, options.kind === "video" ? "togetherai:wan-ai/wan2.7-t2v" : "gpt-image-2.6-flare");
    if (options.kind === "video") { assert.equal(body.args.seconds, 5); assert.equal(body.args.size, "1280x720"); }
    calls.push("puter");
    if (options.error) return Response.json(options.error, { status: 400 });
    return Response.json({ success: true, result: options.url ?? "https://media.example/balloon.png" });
  };
  return calls;
}

test("Astra directs the image and real Puter.js SDK renders it without Gateway", async () => {
  configure();
  const calls = mockServices();
  const result = await generateStudioImage("draw a red balloon");
  assert.deepEqual(result, { ok: true, url: "https://media.example/balloon.png", model: "gpt-image-2.6-flare", engine: "astra-puter" });
  assert.deepEqual(calls, ["astra", "puter"]);
});

test("video uses txt2vid and returns a playable URL, with no Gateway poll", async () => {
  configure(); const calls = mockServices({ kind: "video", url: "https://media.example/balloon.mp4" });
  const result = await generateStudioVideo("a balloon rises");
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.url, "https://media.example/balloon.mp4");
  assert.deepEqual(calls, ["astra", "puter"]);
});

test("missing Puter token does not accept Studio, Gateway or Astra credentials", async () => {
  configure(); delete process.env.PUTER_API_TOKEN; process.env.PUTER_MEDIA_TOKEN = "old-media";
  globalThis.fetch = async () => { assert.fail("must not call any service"); };
  const result = await generateStudioImage("a balloon");
  assert.equal(result.ok, false); if (!result.ok) assert.match(result.error, /PUTER_API_TOKEN/);
});

test("missing Astra credentials do not spend Puter credits", async () => {
  configure(); delete process.env.ASTRA_BEARER;
  globalThis.fetch = async () => { assert.fail("must not call any service"); };
  assert.equal((await generateStudioVideo("a balloon")).ok, false);
});

test("empty and overlong prompts do not call any service", async () => {
  configure(); globalThis.fetch = async () => { assert.fail("unexpected network"); };
  assert.equal((await generateStudioImage(" ")).ok, false);
  assert.equal((await generateStudioVideo("x".repeat(801))).ok, false);
});

test("Astra failure stops before paid rendering without leaking upstream errors", async () => {
  configure(); const calls = mockServices({ astraError: true, brief: "test-astra-bearer private message" });
  const result = await generateStudioImage("a balloon");
  assert.deepEqual(calls, ["astra"]);
  assert.equal(result.ok, false); assert.doesNotMatch(JSON.stringify(result), /test-astra-bearer|private message/);
});

test("unusable Astra brief never starts a paid Puter generation", async () => {
  configure(); const calls = mockServices({ brief: "x".repeat(801) });
  assert.equal((await generateStudioImage("a balloon")).ok, false);
  assert.deepEqual(calls, ["astra"]);
});

for (const url of ["javascript:alert(1)", "file:///tmp/media.png", "https://user:password@media.example/x", "https://media.example/test-puter-secret"]) {
  test(`unsafe or credential-bearing result is rejected: ${url.split(":")[0]}`, async () => {
    configure(); mockServices({ url });
    const result = await generateStudioImage("a balloon"); assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /test-puter-secret|password|alert/);
  });
}

test("Puter credit errors are useful but never leak upstream credential text", async () => {
  configure(); const calls = mockServices({ error: { success: false, error: { code: "insufficient_funds", message: "test-puter-secret" } } });
  const result = await generateStudioImage("a balloon");
  assert.equal(result.ok, false); if (!result.ok) assert.match(result.error, /credits/);
  assert.doesNotMatch(JSON.stringify(result), /test-puter-secret/);
  assert.deepEqual(calls, ["astra", "puter"]);
});
