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

function mockWorker(token: string, stream = false, isError = false) {
  const methods: string[] = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://astra.example/mcp/");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), `Bearer ${token}`);
    if (init?.method === "GET") return new Response(null, { status: 405 });
    assert.match(headers.get("accept") || "", /application\/json/);
    assert.match(headers.get("accept") || "", /text\/event-stream/);
    const request = JSON.parse(String(init?.body));
    methods.push(request.method);
    if (request.method === "initialize") {
      return Response.json({ jsonrpc: "2.0", id: request.id, result: {
        protocolVersion: "2025-03-26", capabilities: { tools: {} },
        serverInfo: { name: "astra-test", version: "1.0.0" },
      } }, { headers: { "Mcp-Session-Id": "test-session" } });
    }
    assert.equal(headers.get("mcp-session-id"), "test-session");
    assert.equal(headers.get("mcp-protocol-version"), "2025-03-26");
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    assert.equal(request.method, "tools/call");
    assert.equal(request.params.name, "astra_chat");
    assert.equal(request.params.arguments.model, "gpt-6.2-astra");
    const reply = { jsonrpc: "2.0", id: request.id, result: {
      content: [{ type: "text", text: isError ? "upstream quota unavailable" : "Astra test reply" }], isError,
    } };
    if (!stream) return Response.json(reply);
    const payload = `: keepalive\n\nevent: message\ndata: ${JSON.stringify(reply)}\n\n`;
    const bytes = new TextEncoder().encode(payload);
    return new Response(new ReadableStream({ start(controller) {
      // Deliberately split a frame across chunks.
      controller.enqueue(bytes.slice(0, 40));
      controller.enqueue(bytes.slice(40));
      controller.close();
    } }), { headers: { "Content-Type": "text/event-stream" } });
  };
  return methods;
}

test("ASTRA_TOKEN enables only the dedicated Astra worker", async () => {
  clearAstra();
  process.env.ASTRA_TOKEN = "test-astra";
  process.env.ASTRA_MCP_URL = "https://astra.example/mcp/";
  process.env.PUTER_API_TOKEN = "test-fable";
  process.env.GEMINI_API_KEY = "test-house";
  assert.equal(astraConfigured(), true);
  const methods = mockWorker("test-astra");
  const result = await runAstra({ prompt: "test" });
  assert.equal(result.engine, "astra-6.2");
  assert.equal(result.text, "Astra test reply");
  assert.deepEqual(methods, ["initialize", "notifications/initialized", "tools/call"]);
});

test("canonical Astra key takes priority over the alias", async () => {
  clearAstra();
  process.env.ASTRA_MCP_TOKEN = "test-canonical";
  process.env.ASTRA_TOKEN = "test-alias";
  process.env.ASTRA_MCP_URL = "https://astra.example/mcp/";
  mockWorker("test-canonical");
  await runAstra({ prompt: "test" });
});

test("new Astra bearer takes priority over older token aliases", async () => {
  clearAstra();
  process.env.ASTRA_BEARER = "test-new-bearer";
  process.env.ASTRA_MCP_TOKEN = "test-old-canonical";
  process.env.ASTRA_TOKEN = "test-old-alias";
  process.env.ASTRA_MCP_URL = "https://astra.example/mcp/";
  mockWorker("test-new-bearer");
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


test("Streamable HTTP accepts split SSE tool replies", async () => {
  clearAstra();
  process.env.ASTRA_MCP_TOKEN = "test-stream";
  process.env.ASTRA_MCP_URL = "https://astra.example/mcp/";
  mockWorker("test-stream", true);
  const result = await runAstra({ prompt: "test" });
  assert.equal(result.text, "Astra test reply");
});

test("SSE tool errors are not reported as model answers or retried", async () => {
  clearAstra();
  process.env.ASTRA_MCP_TOKEN = "test-stream";
  process.env.ASTRA_MCP_URL = "https://astra.example/mcp/";
  const methods = mockWorker("test-stream", true, true);
  await assert.rejects(runAstra({ prompt: "test" }), /upstream quota unavailable/);
  assert.equal(methods.filter(method => method === "tools/call").length, 1);
});
