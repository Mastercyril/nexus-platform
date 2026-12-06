import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { astraConfigured, runAstra } from "./astra-mcp.ts";
import { chamberChat } from "../chamber.server.ts";

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;
afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

function clearAstra() {
  for (const name of ["ASTRA_MCP_TOKEN", "ASTRA_TOKEN", "ASTRA_BEARER", "PUTER_ASTRA_TOKEN"]) {
    delete process.env[name];
  }
}

test("ASTRA_TOKEN enables only the dedicated Astra worker", async () => {
  clearAstra();
  process.env.ASTRA_TOKEN = "test-astra";
  process.env.ASTRA_MCP_URL = "https://astra.example/mcp/";
  process.env.PUTER_API_TOKEN = "test-fable";
  process.env.GEMINI_API_KEY = "test-house";
  assert.equal(astraConfigured(), true);
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.equal(String(url), "https://astra.example/mcp/");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-astra");
    const request = JSON.parse(String(init?.body));
    assert.equal(request.params.name, "astra_chat");
    return Response.json({ jsonrpc: "2.0", id: request.id, result: { content: [{ type: "text", text: "Astra test reply" }] } });
  };
  const result = await runAstra({ prompt: "test" });
  assert.equal(result.engine, "astra-6.2");
  assert.equal(result.text, "Astra test reply");
  assert.equal(calls, 1);
});

test("canonical Astra key takes priority over the alias", async () => {
  clearAstra();
  process.env.ASTRA_MCP_TOKEN = "test-canonical";
  process.env.ASTRA_TOKEN = "test-alias";
  globalThis.fetch = async (_url, init) => {
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-canonical");
    return Response.json({ result: { structuredContent: { text: "ok" } } });
  };
  await runAstra({ prompt: "test" });
});

test("QAI and other Puter credentials cannot enable Astra", async () => {
  clearAstra();
  process.env.PUTER_API_TOKEN = "test-fable";
  process.env.PUTER_MEDIA_TOKEN = "test-media";
  process.env.GEMINI_API_KEY = "test-house";
  assert.equal(astraConfigured(), false);
  globalThis.fetch = async () => { throw new Error("must not fetch"); };
  await assert.rejects(runAstra({ prompt: "test" }), /not configured/);
});

test("house chat never sends the Astra credential or calls its worker", async () => {
  clearAstra();
  process.env.ASTRA_TOKEN = "test-astra";
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.ok(String(url).endsWith("/api/chat"));
    assert.equal(new Headers(init?.headers).has("authorization"), false);
    return Response.json({ message: { content: "House test reply" } });
  };
  const result = await chamberChat({
    messages: [{ role: "user", content: "test" }],
    lane: "house",
    mode: "fast",
    fallback: false,
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.engine, "qai2-v21");
  assert.equal(calls, 1);
});
