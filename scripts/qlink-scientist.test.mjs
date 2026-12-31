import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/chat.js";

function mkRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => {
    r.headers[k] = v;
  };
  r.status = (c) => {
    r.code = c;
    return r;
  };
  r.json = (b) => {
    r.body = b;
    return r;
  };
  r.send = (b) => {
    r.body = b;
    return r;
  };
  r.end = () => r;
  return r;
}

const realFetch = globalThis.fetch;

test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test("POST /api/qlink consults the scientist specialist", async () => {
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.endsWith("/healthz")) return Response.json({ ok: true });
    if (href.endsWith("/api/chat") || href.endsWith("/api/generate")) {
      return Response.json({ message: { content: "QLink carries Q-Token envelopes between 13th Chamber nodes." } });
    }
    throw new Error(`unexpected ${href}`);
  };
  const res = mkRes();
  await handler(
    {
      method: "POST",
      headers: {},
      query: { op: "qlink" },
      url: "/api/chat?op=qlink",
      body: { prompt: "What is QLink?" },
    },
    res,
  );
  assert.equal(res.code, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.consulted, true);
  assert.equal(res.body.skipped, false);
  assert.equal(res.body.specialist?.id, "scientist");
  assert.match(String(res.body.text), /QLink/);
  assert.equal(res.body.envelope?.protocol, "qlink-qtoken");
  assert.equal(JSON.stringify(res.body).includes("modal.run"), false);
});

test("POST /api/qlink falls back when the scientist is down", async () => {
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  const res = mkRes();
  await handler(
    {
      method: "POST",
      headers: {},
      query: { op: "qlink" },
      url: "/api/chat?op=qlink",
      body: { prompt: "What is Universal Codex Pi?" },
    },
    res,
  );
  assert.equal(res.code, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.consulted, false);
  assert.equal(res.body.skipped, true);
  assert.equal(typeof res.body.reason, "string");
});
