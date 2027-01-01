import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import mcp from "../api/mcp.js";

async function rpc(body, headers = {}) {
  const res = {
    statusCode: 200,
    ended: false,
    setHeader() {},
    status(n) {
      this.statusCode = n;
      return this;
    },
    json(v) {
      this.value = v;
      this.ended = true;
    },
    end() {
      this.ended = true;
    },
  };
  await mcp({ method: "POST", url: "/", headers: { host: "nexus.test", ...headers }, body }, res);
  return res;
}
const call = (name, args, headers) =>
  rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, headers);

test("nexus_chat allows a cold start and shares one deadline across QAI2 formats", async (t) => {
  const controller = new AbortController();
  const timeout = t.mock.method(AbortSignal, "timeout", () => controller.signal);
  const signals = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    signals.push(init.signal);
    if (signals.length === 1) return Response.json({}, { status: 404 });
    return Response.json({ choices: [{ message: { content: "ready" } }] });
  });
  const out = await call("nexus_chat", { prompt: "hello" });
  assert.equal(out.value.result.structuredContent.text, "ready");
  assert.deepEqual(timeout.mock.calls.map((c) => c.arguments[0]), [90_000]);
  assert.equal(signals.length, 2);
  assert.ok(signals.every((s) => s === controller.signal));
});

test("nexus_chat does not retry or return stale content after the response deadline", async (t) => {
  const controller = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => controller.signal);
  const network = t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    async json() {
      controller.abort(new DOMException("deadline reached", "TimeoutError"));
      return { message: { content: "stale" } };
    },
  }));
  const out = await call("nexus_chat", { prompt: "hello" });
  assert.equal(out.value.error.code, -32000);
  assert.equal(out.value.error.message, "deadline reached");
  assert.equal(network.mock.callCount(), 1);
});

test("/mcp is a rewrite, so POST clients never see a redirect", () => {
  const cfg = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.ok(cfg.rewrites.some((r) => r.source === "/mcp" && r.destination === "/api/mcp"));
  assert.ok(!cfg.redirects.some((r) => r.source === "/mcp"));
});

test("notifications get an empty 202 and ping gets an empty result", async () => {
  const note = await rpc({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(note.statusCode, 202);
  assert.equal(note.value, undefined);
  assert.ok(note.ended);
  assert.deepEqual((await rpc({ jsonrpc: "2.0", id: 7, method: "ping" })).value, {
    jsonrpc: "2.0",
    id: 7,
    result: {},
  });
});

test("quantum tools advertise no credential arguments and refuse them", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("network disabled");
  });
  const { tools } = (await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })).value.result;
  const quantum = tools.filter((x) => x.name.startsWith("quantum_"));
  assert.equal(quantum.length, 5);
  for (const tool of quantum)
    for (const k of ["apiKey", "token", "crn", "instanceCrn"]) {
      assert.ok(!(k in tool.inputSchema.properties));
      const out = await call(tool.name, { [k]: "SENTINEL", qasm: "x", jobId: "j" });
      assert.match(out.value.error.message, /Do not send IBM credentials/);
      assert.ok(!JSON.stringify(out.value).includes("SENTINEL"));
    }
  assert.equal(network.mock.callCount(), 0);
});

test("quantum tools forward circuit fields and caller headers only", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  await call(
    "quantum_submit",
    { qasm: "OPENQASM 3.0;", shots: 100, op: "token", extra: 1 },
    { "x-ibm-api-key": "k", "x-ibm-crn": "c" },
  );
  const [url, init] = network.mock.calls[0].arguments;
  assert.equal(url, "https://nexus.test/api/quantum");
  assert.deepEqual(JSON.parse(init.body), { op: "submit", qasm: "OPENQASM 3.0;", shots: 100 });
  assert.equal(init.headers["x-ibm-api-key"], "k");
  assert.equal(init.headers["x-ibm-crn"], "c");
});
