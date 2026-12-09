import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { chamberChat } from "./chamber.server.ts";
import { argonMcpUrl, DEFAULT_ARGON_MCP } from "./engines/puter-lanes.ts";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
});

test("argon URL works when only ARGON_MCP_URL is set", () => {
  process.env.ARGON_MCP_URL = "https://argon.example/mcp";
  delete process.env.ARGON_MCP_KEY;
  assert.equal(argonMcpUrl(), "https://argon.example/mcp");
  process.env.ARGON_MCP_KEY = "secret key";
  assert.equal(argonMcpUrl(), "https://argon.example/mcp?key=secret%20key");
  delete process.env.ARGON_MCP_URL;
  delete process.env.ARGON_MCP_KEY;
  assert.equal(argonMcpUrl(), DEFAULT_ARGON_MCP);
});

test("direct Gemini body has no sampling params and does not end on a model turn", async () => {
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.CHAMBER_TOKEN;
  process.env.GEMINI_API_KEY = "test-direct";
  process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
  let body: { contents?: { role: string }[]; generationConfig?: Record<string, unknown> } = {};
  globalThis.fetch = async (url, options) => {
    const target = String(url);
    if (target.includes("modal.run")) return Response.json({}, { status: 503 });
    assert.match(target, /models\/gemini-3\.5-flash-lite:generateContent/);
    body = JSON.parse(String(options?.body));
    return Response.json({ candidates: [{ content: { parts: [{ text: "Backed up." }] } }] });
  };
  const result = await chamberChat({
    messages: [
      { role: "user", content: "Continue the thought" },
      { role: "assistant", content: "Earlier model turn" },
    ],
    fallback: true,
    lane: "house",
  });
  assert.equal(result.ok, true);
  assert.equal(body.generationConfig?.temperature, undefined);
  assert.equal(body.generationConfig?.topP, undefined);
  assert.equal(body.generationConfig?.top_p, undefined);
  assert.equal(body.contents?.at(-1)?.role, "user");
});

test("deep mode calls Argon, then the QAI2 deep model, then Gemini", async () => {
  process.env.ARGON_MCP_URL = "https://argon.example/mcp";
  delete process.env.ARGON_MCP_KEY;
  process.env.QAI2_DEEP_MODEL = "qai2-qtransform";
  process.env.GEMINI_API_KEY = "test-direct";
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.CHAMBER_TOKEN;
  const calls: string[] = [];
  globalThis.fetch = async (url, options) => {
    const target = String(url);
    calls.push(target);
    const body = JSON.parse(String(options?.body || "{}"));
    if (target.includes("argon.example")) {
      assert.equal(body.method, "tools/call");
      assert.equal(body.params.name, "argon_research");
      return Response.json({}, { status: 503 });
    }
    if (target.includes("modal.run")) {
      assert.equal(body.model, "qai2-qtransform");
      return Response.json({}, { status: 502 });
    }
    if (target.includes("generativelanguage")) {
      assert.equal(body.generationConfig.temperature, undefined);
      assert.equal(body.contents.at(-1).role, "user");
      return Response.json({ candidates: [{ content: { parts: [{ text: "Gemini after QAI2." }] } }] });
    }
    return Response.json({}, { status: 500 });
  };
  const result = await chamberChat({
    messages: [
      { role: "user", content: "Research the history of Q-tokens" },
      { role: "assistant", content: "A previous note" },
    ],
    fallback: true,
    lane: "argon",
    mode: "research",
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.engine, "gemini-fallback");
  const argon = calls.findIndex((url) => url.includes("argon.example"));
  const qai = calls.findIndex((url) => url.includes("modal.run"));
  const gemini = calls.findIndex((url) => url.includes("generativelanguage"));
  assert.equal(calls[0], "https://argon.example/mcp");
  assert.ok(qai > argon);
  assert.ok(gemini > qai);
  assert.equal(calls.some((url) => /13thchamber(inc)?\.puter\.site/.test(url)), false);
});
