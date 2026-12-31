import test from "node:test";
import assert from "node:assert/strict";
import chat from "../api/chat.js";

const OWNER = "o".repeat(40);
const realFetch = globalThis.fetch;

function mkRes() {
  return {
    code: 0,
    body: null,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
  };
}

async function ask(headers) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    calls.push(u);
    if (u.includes("/rest/v1/rpc/nexus_knowledge_recall")) {
      return new Response(JSON.stringify([
        { id: "notion:abc:c0", title: "Universal Codex Pi", body: "Figure-eight knot notes.", metadata: { source: "notion" }, score: 2 },
      ]), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.includes("/api/chat") || u.includes("/v1/chat/completions")) {
      return new Response(JSON.stringify({ message: { content: "Test reply about the knot." }, choices: [{ message: { content: "Test reply about the knot." } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const res = mkRes();
    await chat({ method: "POST", query: {}, url: "/api/chat", headers: { "content-type": "application/json", ...headers }, body: { prompt: "Explain the Universal Codex Pi figure-eight knot", memory: false } }, res);
    return { res, recalled: calls.some((u) => u.includes("nexus_knowledge_recall")) };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test("cloud recall runs only for requests carrying the owner key", async (t) => {
  const saved = {};
  for (const k of ["NEXUS_OWNER_KEY", "SUPABASE_URL", "SUPABASE_ANON_KEY", "NEXUS_MEMORY_TOKEN"]) saved[k] = process.env[k];
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    globalThis.fetch = realFetch;
  });
  process.env.NEXUS_OWNER_KEY = OWNER;
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "anon-test";
  process.env.NEXUS_MEMORY_TOKEN = "memory-test";

  const anon = await ask({});
  assert.equal(anon.res.code, 200);
  assert.equal(anon.recalled, false, "anonymous request must not query the private knowledge store");
  assert.deepEqual(anon.res.body.cloud_recall, { count: 0, sources: [] });

  const wrong = await ask({ "x-nexus-owner-key": "x".repeat(40) });
  assert.equal(wrong.recalled, false);
  assert.equal(wrong.res.body.cloud_recall.count, 0);

  const visitor = await ask({ "x-nexus-code": "a".repeat(32), "x-nexus-secret": "s".repeat(32) });
  assert.equal(visitor.recalled, false, "a visitor identity is not the owner");
  assert.equal(visitor.res.body.cloud_recall.count, 0);

  const owner = await ask({ "x-nexus-owner-key": OWNER });
  assert.equal(owner.recalled, true);
  assert.equal(owner.res.body.cloud_recall.count, 1);
  assert.equal(owner.res.body.cloud_recall.sources[0].source, "notion");

  const bearer = await ask({ authorization: "Bearer " + OWNER });
  assert.equal(bearer.recalled, true);
  assert.equal(bearer.res.body.cloud_recall.count, 1);

  delete process.env.NEXUS_OWNER_KEY;
  const unconfigured = await ask({ "x-nexus-owner-key": OWNER });
  assert.equal(unconfigured.recalled, false, "no configured owner key means nobody is the owner");
  assert.equal(unconfigured.res.body.cloud_recall.count, 0);
});

test("chat CORS preflight allows the owner key header", async () => {
  const res = mkRes();
  await chat({ method: "OPTIONS", query: {}, url: "/api/chat", headers: {} }, res);
  assert.match(String(res.headers["Access-Control-Allow-Headers"]), /X-Nexus-Owner-Key/);
});
