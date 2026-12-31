import test from "node:test";
import assert from "node:assert/strict";
import {
  gel,
  grade,
  escort,
  evolve,
  strategies,
  retention,
  reinforce,
  selectMemories,
} from "../api/_lib/evolution.mjs";
import { memoryMap, loadRecord } from "../api/_lib/private-store.mjs";
import { learnFrom, recallGraphFor } from "../api/_lib/recall.mjs";
import { handlePrivateRecord } from "../api/_lib/memory-api.mjs";
import { qlinkInterconnect } from "../api/_lib/qlink-mesh.mjs";
import chat from "../api/chat.js";
import { chamberChat } from "../src/lib/chamber.server.ts";
import { loadBank, learnLocal, localPlan, clearBank } from "../src/lib/memory-bank.ts";

const day = 86400000,
  code = "a".repeat(32),
  secret = "b".repeat(64);
const text = "Build a qudit circuit",
  answer = "Test a qudit circuit with three levels because an unused state can occur.";
const meta = { strategy: "technical", score: grade(text, answer) };

test("memory curve, strengthening, archive and recovery", () => {
  const row = { ts: 0 };
  assert.equal(retention(row, 0).tier, "working");
  assert.equal(retention(row, day).tier, "short-term");
  assert.equal(retention(row, 2 * day).strength, Math.exp(-1));
  assert.equal(retention(row, 7 * day).tier, "archive");
  const learned = reinforce(reinforce(row, day), 2 * day);
  assert.equal(retention(learned, 3 * day).tier, "consolidated");
  assert.ok(retention(learned, 4 * day).strength > retention(row, 2 * day).strength);
});

test("dreams use surviving older sources and do not replace original records", () => {
  const rows = ["cobalt lake", "cobalt sky", "blue sky"].map((summary, id) => ({
    id,
    summary,
    ts: 0,
  }));
  const result = selectMemories(rows, "cobalt", 5 * day);
  assert.deepEqual(result.dreams, [[0, 1]]);
  assert.match(result.picked[0], /lake.*sky/);
  assert.deepEqual(selectMemories(rows.slice(1), "cobalt", 5 * day).picked, ["cobalt sky"]);
  assert.equal(rows[0].summary, "cobalt lake");
  assert.deepEqual(selectMemories(rows, "other", 5 * day).ids, []);
});

test("all strategies, exact GEL weighting, trial, regression and check rollback", () => {
  const prompts = ["compare", "fairness", "forecast", "meaning", "invent", "code", "derive", "who"];
  assert.deepEqual(
    prompts.map((p) => escort(p).strategy),
    strategies,
  );
  assert.equal(
    gel({ substance: 80, depth: 60, relevance: 90, creativity: 40, technical_accuracy: 70 }),
    73.5,
  );
  assert.throws(() => gel({ substance: 101 }));
  const trial = evolve({}, "technical", { gel: 73, eligible: true });
  assert.equal(escort("compare code", trial.policy).strategy, "technical");
  for (const [gel, pass] of [
    [67, true],
    [84, false],
  ]) {
    const next = evolve(trial.policy, "technical", { gel, eligible: true }, pass);
    assert.equal(next.action, "rollback");
    assert.equal(next.policy.technical.weight, 1);
    assert.equal(escort("compare code", next.policy).strategy, "comparative");
  }
  assert.equal(escort("meaning", trial.policy).strategy, "philosophical");
});

test("private graph isolation, reinforcement, secret exclusion, deletion", async () => {
  const io = memoryMap();
  await learnFrom(code, secret, text, meta, io);
  const g = await recallGraphFor(code, secret, "qudit", io);
  assert.deepEqual(g.linkedThreads, [text]);
  assert.equal(g.policy.technical.count, 1);
  assert.deepEqual((await recallGraphFor(code, "c".repeat(64), "qudit", io)).linkedThreads, []);
  assert.deepEqual((await recallGraphFor("d".repeat(32), secret, "qudit", io)).linkedThreads, []);
  await learnFrom(code, secret, "Explain a qudit test", { ...meta, recalledIds: g.ids }, io);
  assert.equal((await loadRecord(io, code, secret)).record.threads[0].recalls, 1);
  assert.equal((await learnFrom(code, secret, "My API key is omitted", meta, io)).saved, false);
  await handlePrivateRecord("POST", code, secret, { action: "clear" }, io, "memory");
  const cleared = await recallGraphFor(code, secret, "qudit", io);
  assert.deepEqual(cleared.linkedThreads, []);
  assert.equal(cleared.policy, undefined);
});

test("browser-local policy survives reload, respects opt-out and clears", () => {
  const kv = new Map();
  const prev = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k) => kv.get(k) ?? null,
      setItem: (k, v) => kv.set(k, v),
    },
  });
  try {
    const bank = loadBank(code);
    learnLocal(bank, text, answer, localPlan(bank, text), true);
    const reloaded = loadBank(code);
    assert.equal(localPlan(reloaded, "compare qudit").strategy, "technical");
    assert.match(localPlan(reloaded, "qudit").context, /three levels/);
    assert.equal(localPlan(reloaded, "qudit", false).context, "");
    assert.equal(localPlan(clearBank(reloaded), "qudit").context, "");
  } finally {
    if (prev) Object.defineProperty(globalThis, "localStorage", prev);
    else delete globalThis.localStorage;
  }
});

test("QLink ranks eligible candidates, excludes bad synthesis, persists strategy only for owner", async () => {
  const store = memoryMap();
  const replies = [answer, "Maybe.", "I ran live on ibm_torino using the qudit circuit test."];
  const r = await qlinkInterconnect(text, {
    identity: { code, secret },
    store,
    models: ["josephdougherty483/qai2-qtransform"],
    fetchImpl: async () => Response.json({ reply: replies.shift() }),
  });
  assert.equal(r.selected, "architect");
  assert.equal(r.ranking[2].eligible, false);
  assert.equal(r.degraded, true);
  assert.equal(r.text, answer);
  assert.equal(r.memory, true);
  assert.equal((await recallGraphFor(code, secret, text, store)).policy.technical.count, 1);
});

test("website and public chat each need one primary request on success, no backup on opt-out", async (t) => {
  const calls = [];
  let offline = false;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push(String(url));
    return offline
      ? new Response("", { status: 503 })
      : Response.json({ message: { content: answer } });
  });
  const input = { messages: [{ role: "user", content: text }], lane: "house", fallback: true };
  const res = {
    setHeader() {},
    status(n) {
      this.code = n;
      return this;
    },
    json(obj) {
      this.data = obj;
    },
  };
  assert.equal((await chamberChat(input)).engine, "qai2-v21");
  await chat({ method: "POST", headers: {}, body: input }, res);
  assert.equal(res.data.escort, "technical");
  assert.equal(res.data.fallback_used, false);
  const primaryCalls = () => calls.filter((url) => /\/(api\/chat|v1\/chat\/completions)$/.test(url));
  assert.equal(primaryCalls().length, 2);
  offline = true;
  await chat({ method: "POST", headers: {}, body: { ...input, fallback: false } }, res);
  assert.equal(res.code, 503);
  assert.equal((await chamberChat({ ...input, fallback: false })).ok, false);
  assert.ok(calls.every((url) => /\/(api\/chat|v1\/chat\/completions|healthz)$/.test(url)));
});
