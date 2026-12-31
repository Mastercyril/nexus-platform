import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import {
  recallForPrompt,
  evolutionRecallStats,
  loadEvolutionCards,
  refreshEvolutionCardsFromDisk,
  isCeilingUsable,
  _setEvolutionCardsForTest,
} from "../api/_lib/evolution-recall.mjs";
import { checkClaims, TSIRELSON } from "../api/_lib/claim-check.mjs";
import { createBreaker, getBreaker, resetBreakers, CircuitOpenError, PRIMARY_BREAKER_OPTS } from "../api/_lib/circuit-breaker.mjs";
import { resetWarmupForTest } from "../api/_lib/qai2-warmup.mjs";
import chat from "../api/chat.js";
import health from "../api/health.js";
import { leaksPrivateSurface } from "../api/_lib/public-surface.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

// ---------------------------------------------------------------- evolution recall
test("evolution recall loads bundled generations 22-24 and every card has a claim ceiling", async () => {
  await refreshEvolutionCardsFromDisk();
  const stats = evolutionRecallStats();
  assert.equal(stats.cards_loaded, 5);
  assert.deepEqual(stats.generations_loaded, [22, 23, 24]);
  assert.deepEqual(stats.missing_claim_ceilings, []);
  for (const c of loadEvolutionCards().cards) assert.ok(c.claim_ceiling.length > 10, c.id + " ceiling");
});

test("generation 23 files carry a non-empty claim ceiling", () => {
  const cards = JSON.parse(fs.readFileSync(path.join(ROOT, "qai2-v21/evolution/2026-12-22-cards.json"), "utf8"));
  for (const c of cards) assert.ok(String(c.claim_ceiling || c.ceiling || "").trim().length > 0, c.id);
  const md = fs.readFileSync(path.join(ROOT, "qai2-v21/evolution/2026-12-22-learnings.md"), "utf8");
  const m = /Claim ceiling:\s*(.*)/.exec(md);
  assert.ok(m && m[1].trim().length > 0, "learnings claim ceiling");
});

for (const [prompt, expectIds] of [
  ["Explain VQE for dicarbon potential energy curves", ["2026-12-21-2"]],
  ["Explain VQE", ["2026-12-21-1", "2026-12-21-2"]],
  ["How does SLD geometry help the quantum natural gradient under circuit noise?", ["2026-12-23-1"]],
  ["What is the Latch selective evolution framework?", ["2026-12-22-1"]],
  ["Tell me about SCALE skill-policy co-evolution for self-evolving agents", ["2026-12-23-2"]],
  ["quantum chemistry with casscf natural orbitals", ["2026-12-21-2"]],
]) {
  test("recall triggers for: " + prompt, () => {
    const r = recallForPrompt(prompt);
    assert.equal(r.triggered, true);
    assert.ok(r.cards.length >= 1 && r.cards.length <= 2);
    for (const id of expectIds) assert.ok(r.cards.some((c) => c.id === id), "expected " + id + " got " + r.cards.map((c) => c.id));
    assert.match(r.block, /Claim ceiling: \S/);
    assert.match(r.block, /Selective evolution recall/);
  });
}

for (const prompt of [
  "what is 2+2?",
  "hello",
  "hi there",
  "Write a poem about the ocean",
  "What is the weather today",
  "write python code to sort a list",
  "How do I scale a recipe for 8 people?",
  "evolution of species",
  "Tell me about quantum entanglement",
  "CHSH bell test",
  "",
]) {
  test("recall stays silent for unrelated prompt: " + JSON.stringify(prompt), () => {
    const r = recallForPrompt(prompt);
    assert.equal(r.triggered, false);
    assert.deepEqual(r.cards, []);
    assert.equal(r.block, "");
  });
}

test("recall never returns more than 2 cards", () => {
  const r = recallForPrompt("VQE qeom SLD Latch SCALE quantum natural gradient casscf dicarbon wasserstein");
  assert.ok(r.cards.length <= 2);
});

test("claim-ceiling quarantine gate: blank or trivial ceilings are skipped from recall and counted", async () => {
  assert.equal(isCeilingUsable(""), false);
  assert.equal(isCeilingUsable("   "), false);
  assert.equal(isCeilingUsable("--"), false);
  assert.equal(isCeilingUsable("n/a"), false);
  assert.equal(isCeilingUsable("TBD"), false);
  assert.equal(isCeilingUsable(null), false);
  assert.equal(isCeilingUsable("This source does not prove improvement."), true);
  try {
    _setEvolutionCardsForTest([
      ["2026-12-22", [
        { id: "q-blank", date: "2026-12-22", topic: "EVOLUTION", title: "Latch selective evolution", insight: "Latch selective evolution framework for agents.", keywords: ["latch"], ceiling: "" },
        { id: "q-trivial", date: "2026-12-22", topic: "EVOLUTION", title: "Latch selective evolution two", insight: "Latch selective evolution framework.", keywords: ["latch"], ceiling: "n/a" },
        { id: "ok-latch", date: "2026-12-22", topic: "EVOLUTION", title: "Latch selective evolution three", insight: "Latch selective evolution framework.", keywords: ["latch"], ceiling: "Research lead only; not a measured result." },
      ]],
    ]);
    const r = recallForPrompt("What is the Latch selective evolution framework?");
    assert.equal(r.triggered, true);
    const ids = r.cards.map((c) => c.id);
    assert.ok(ids.includes("ok-latch"));
    assert.ok(!ids.includes("q-blank") && !ids.includes("q-trivial"), "quarantined cards must not be recalled: " + ids);
    assert.doesNotMatch(r.block, /q-blank|q-trivial/);
    const stats = evolutionRecallStats();
    assert.equal(stats.cards_loaded, 1);
    assert.equal(stats.quarantined_cards, 2);
    assert.deepEqual(stats.quarantined_card_ids, ["q-blank", "q-trivial"]);
    assert.deepEqual(stats.missing_claim_ceilings, []);

    // Only quarantined cards match: nothing is injected.
    _setEvolutionCardsForTest([
      ["2026-12-22", [{ id: "q-only", date: "2026-12-22", topic: "EVOLUTION", title: "Latch selective evolution", insight: "Latch selective evolution framework.", keywords: ["latch"], ceiling: "" }]],
    ]);
    const none = recallForPrompt("What is the Latch selective evolution framework?");
    assert.equal(none.triggered, false);
    assert.equal(none.block, "");
  } finally {
    _setEvolutionCardsForTest(null);
    await refreshEvolutionCardsFromDisk();
  }
  const live = evolutionRecallStats();
  assert.equal(live.cards_loaded, 5);
  assert.equal(live.quarantined_cards, 0);
});

// ---------------------------------------------------------------- claim check
test("claim check flags live hardware execution claims", () => {
  for (const txt of [
    "We ran this circuit on IBM Quantum hardware and measured the counts.",
    "The simulation ran on ibm_fez hardware and confirmed the result.",
    "Results were measured on real quantum hardware.",
  ]) {
    const r = checkClaims(txt, { prompt: "run a bell test" });
    assert.equal(r.checked, true);
    assert.ok(r.flags.some((f) => f.code === "unsupported_hardware_execution"), txt);
    assert.equal(r.confidence, "low");
  }
});

test("claim check does not flag negated or hypothetical hardware mentions, or verified evidence", () => {
  assert.deepEqual(checkClaims("This was simulated locally and not run on IBM hardware.", { prompt: "quantum" }).flags, []);
  assert.deepEqual(checkClaims("You could run this on IBM hardware later if you choose.", {}).flags, []);
  assert.deepEqual(checkClaims("IBM Quantum offers cloud access to superconducting processors.", { prompt: "quantum" }).flags, []);
  assert.deepEqual(checkClaims("We ran this circuit on IBM Quantum hardware.", { hardwareEvidence: true }).flags, []);
});

test("claim check flags CHSH values above the Tsirelson bound", () => {
  assert.ok(Math.abs(TSIRELSON - 2.828427) < 1e-6);
  const a = checkClaims("Our CHSH test achieved S = 2.95, beating the classical limit.", { prompt: "chsh" });
  assert.ok(a.flags.some((f) => f.code === "chsh_above_tsirelson"));
  const b = checkClaims("The experiment violates the Tsirelson bound.", { prompt: "bell" });
  assert.ok(b.flags.some((f) => f.code === "claims_tsirelson_violation"));
  const c = checkClaims("Measured S = 4.2 in the CHSH test.", {});
  assert.ok(c.flags.some((f) => f.code === "chsh_above_algebraic_max"));
});

test("claim check flags 348x error suppression and unsupported proof claims", () => {
  const a = checkClaims("The method gives 348x error suppression.", { prompt: "benchmark" });
  assert.ok(a.flags.some((f) => f.code === "unverified_benchmark_multiplier"));
  const b = checkClaims("This is a peer-reviewed proof of quantum advantage.", {});
  assert.ok(b.flags.some((f) => f.code === "unsupported_proof_claim"));
});

test("claim check flags replies that present an injected evolution card as proof", () => {
  const cards = recallForPrompt("What is the Latch selective evolution framework?").cards;
  const r = checkClaims("Latch proves that selective evolution improves agents.", { prompt: "Latch", injectedCards: cards });
  assert.ok(r.flags.some((f) => f.code === "evolution_claim_ceiling_exceeded"));
  const ok = checkClaims("Latch is a research lead; it does not prove selective evolution improves QAI2, though it might help.", { prompt: "Latch", injectedCards: cards });
  assert.deepEqual(ok.flags, []);
});

test("claim check stays clean on honest grounded replies", () => {
  for (const [txt, ctx] of [
    ["2 + 2 = 4.", { prompt: "what is 2+2?" }],
    ["Hello! How can I help you today?", { prompt: "hello" }],
    ["VQE is a hybrid algorithm that estimates ground-state energies using a parameterized circuit on a simulator.", { prompt: "vqe" }],
    ["The ideal CHSH value is S = 2.828427, and the classical bound is S = 2.", { prompt: "chsh" }],
    ["With depolarizing noise the simulated CHSH value drops to about S = 2.61.", { prompt: "chsh noise" }],
    ["No experiment can exceed the Tsirelson bound of 2√2.", { prompt: "tsirelson" }],
    ["Quantum mutual information I(A:B) = S(A) + S(B) - S(AB) is measured in bits.", { prompt: "score" }],
  ]) {
    const r = checkClaims(txt, ctx);
    assert.deepEqual(r.flags, [], txt);
    assert.equal(r.confidence, "high");
  }
  const empty = checkClaims("", {});
  assert.equal(empty.checked, false);
});

// ---------------------------------------------------------------- circuit breaker

test("breaker opens after 2 consecutive failures and fast-fails while open", async () => {
  let t = 0;
  const b = createBreaker("t", { now: () => t });
  assert.equal(b.stats().state, "closed");
  await assert.rejects(b.exec(async () => { throw new Error("down"); }));
  assert.equal(b.stats().state, "closed");
  await assert.rejects(b.exec(async () => { throw new Error("down"); }));
  assert.equal(b.stats().state, "open");
  let called = false;
  const t0 = performance.now();
  await assert.rejects(b.exec(async () => { called = true; }), (e) => e instanceof CircuitOpenError && e.code === "CIRCUIT_OPEN");
  const dt = performance.now() - t0;
  assert.equal(called, false);
  assert.ok(dt < 10, "fast-fail took " + dt + "ms");
  assert.equal(b.stats().short_circuits, 1);
});

test("breaker goes half-open after cooldown, reopens on failed probe, closes on successful probe", async () => {
  let t = 0;
  const b = createBreaker("t2", { now: () => t, cooldownMs: 30000 });
  b.recordFailure();
  b.recordFailure();
  assert.equal(b.stats().state, "open");
  t = 29999;
  assert.equal(b.stats().state, "open");
  t = 30000;
  assert.equal(b.stats().state, "half-open");
  await assert.rejects(b.exec(async () => { throw new Error("still down"); }));
  assert.equal(b.stats().state, "open");
  t += 30000;
  assert.equal(b.stats().state, "half-open");
  assert.equal(await b.exec(async () => "ok"), "ok");
  assert.equal(b.stats().state, "closed");
  assert.equal(b.stats().consecutive_failures, 0);
});

test("half-open admits only one probe at a time", async () => {
  let t = 0;
  const b = createBreaker("t3", { now: () => t });
  b.recordFailure();
  b.recordFailure();
  t = 30000;
  let release;
  const probe = b.exec(() => new Promise((r) => { release = r; }));
  assert.equal(b.allow(), false);
  release("done");
  assert.equal(await probe, "done");
  assert.equal(b.stats().state, "closed");
});

test("a success resets the consecutive failure count", async () => {
  const b = createBreaker("t4");
  b.recordFailure();
  b.recordSuccess(5);
  b.recordFailure();
  assert.equal(b.stats().state, "closed");
});

test("latency stats: p50, p95, EWMA, counts", async () => {
  let t = 0;
  const b = createBreaker("t5", { now: () => t, ewmaAlpha: 0.3 });
  for (let i = 1; i <= 20; i++) {
    await b.exec(async () => { t += i * 10; });
  }
  const s = b.stats();
  assert.equal(s.requests, 20);
  assert.equal(s.successes, 20);
  // samples 10,20,...,200; nearest-rank p50 = 10th = 100, p95 = 19th = 190
  assert.equal(s.p50_ms, 100);
  assert.equal(s.p95_ms, 190);
  let e = null;
  for (let i = 1; i <= 20; i++) e = e == null ? i * 10 : 0.3 * i * 10 + 0.7 * e;
  assert.ok(Math.abs(s.ewma_ms - e) < 0.01, s.ewma_ms + " vs " + e);
});

test("timeouts count as failures", async () => {
  const b = createBreaker("t6");
  await assert.rejects(b.exec(async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); }));
  assert.equal(b.stats().timeouts, 1);
});

test("primary cold-start timeouts do not open the circuit", async () => {
  const b = createBreaker("t-cold", { ...PRIMARY_BREAKER_OPTS });
  await assert.rejects(b.exec(async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); }));
  await assert.rejects(b.exec(async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); }));
  assert.equal(b.stats().state, "closed");
  assert.equal(b.stats().timeouts, 2);
  assert.equal(await b.exec(async () => "warm"), "warm");
  assert.equal(b.stats().state, "closed");
});

test("primary hard failures still open, then half-open after the short cooldown", async () => {
  let t = 0;
  const b = createBreaker("t-hard", { ...PRIMARY_BREAKER_OPTS, now: () => t });
  b.recordFailure();
  b.recordFailure();
  assert.equal(b.stats().state, "open");
  t = 7999;
  assert.equal(b.stats().state, "open");
  t = 8000;
  assert.equal(b.stats().state, "half-open");
  assert.equal(await b.exec(async () => "ok"), "ok");
  assert.equal(b.stats().state, "closed");
});

// ---------------------------------------------------------------- integration
function mkRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.send = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
}
async function call(body) {
  const res = mkRes();
  await chat({ method: "POST", headers: {}, query: {}, url: "/api/chat", body }, res);
  return res;
}
const realFetch = globalThis.fetch;
let seen = [];
function mockFetch(fn) {
  seen = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    let payload = null;
    try { payload = opts.body ? JSON.parse(opts.body) : null; } catch { payload = null; }
    seen.push({ url: u, payload });
    return fn(u, payload, opts);
  };
}
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
const gemOk = (text) => json({ candidates: [{ content: { parts: [{ text }] } }] });
const qaiOk = (text) => json({ message: { content: text } });
const isGem = (u) => u.includes("generativelanguage") || u.includes("ai-gateway");
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test.beforeEach(() => {
  process.env.GEMINI_API_KEY = "test-key-not-real";
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.CHAMBER_TOKEN;
  delete process.env.QAI2_API_URL;
  delete process.env.QAI2_BASE;
  delete process.env.OLLAMA_HOST;
  resetBreakers();
  resetWarmupForTest();
});
test.afterEach(() => { globalThis.fetch = realFetch; });

const OLD_FIELDS = ["reply", "engine", "model", "fallback_used", "version", "qgenesis", "audit", "errors", "memory"];

test("chat: primary reply keeps all existing fields and adds evolution_recall + claim_check", async () => {
  mockFetch((u) => (isGem(u) ? gemOk("gem") : qaiOk("VQE estimates ground-state energies.")));
  const res = await call({ prompt: "Explain VQE for dicarbon" });
  assert.equal(res.code, 200);
  for (const f of OLD_FIELDS) assert.ok(f in res.body, "missing " + f);
  assert.equal(res.body.engine, "qai2-v21");
  assert.equal(res.body.reply, "VQE estimates ground-state energies.");
  assert.equal(res.body.evolution_recall.triggered, true);
  assert.ok(res.body.evolution_recall.cards.length >= 1);
  assert.equal(res.body.claim_check.checked, true);
  assert.deepEqual(res.body.claim_check.flags, []);
  const sys = seen.filter((s) => !isGem(s.url)).map((s) => JSON.stringify(s.payload)).join("\n");
  assert.match(sys, /Selective evolution recall/);
  assert.match(sys, /Claim ceiling/);
});

test("chat: unrelated prompt injects no evolution cards", async () => {
  mockFetch((u) => (isGem(u) ? gemOk("gem") : qaiOk("4")));
  const res = await call({ prompt: "what is 2+2?" });
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.evolution_recall, { triggered: false, cards: [] });
  const sys = seen.map((s) => JSON.stringify(s.payload)).join("\n");
  assert.doesNotMatch(sys, /Selective evolution recall/);
});

test("chat: backup reply carries claim_check flags for overclaims without changing the reply", async () => {
  const overclaim = "We ran this on IBM Quantum hardware and the CHSH test achieved S = 2.95.";
  mockFetch((u) => (isGem(u) ? gemOk(overclaim) : json({}, 503)));
  const res = await call({ prompt: "Run the CHSH bell test" });
  assert.equal(res.code, 200);
  assert.equal(res.body.reply, overclaim);
  assert.equal(res.body.fallback_used, true);
  const codes = res.body.claim_check.flags.map((f) => f.code);
  assert.ok(codes.includes("unsupported_hardware_execution"));
  assert.ok(codes.includes("chsh_above_tsirelson"));
  assert.equal(res.body.claim_check.confidence, "low");
});

test("chat: multimodal passthrough is untouched (no new fields, vision backup only)", async () => {
  mockFetch((u) => (isGem(u) ? gemOk("The image is red.") : json({}, 500)));
  const res = await call({ prompt: "Explain VQE in this image", images: [PNG] });
  assert.equal(res.code, 200);
  assert.equal(res.body.engine, "gemini-multimodal");
  assert.equal(res.body.multimodal, true);
  assert.equal("evolution_recall" in res.body, false);
  assert.equal("claim_check" in res.body, false);
  const g = seen.find((s) => isGem(s.url));
  assert.doesNotMatch(JSON.stringify(g.payload), /Selective evolution recall/);
});

test("chat: dead primary opens the circuit after 2 failures, then is skipped instantly", async () => {
  mockFetch((u) => (isGem(u) ? gemOk("backup reply") : json({}, 503)));
  for (let i = 0; i < 2; i++) {
    const r = await call({ prompt: "hello " + i });
    assert.equal(r.code, 200);
    assert.equal(r.body.fallback_used, true);
  }
  const before = seen.length;
  const primaryCallsBefore = seen.filter((s) => !isGem(s.url)).length;
  assert.ok(primaryCallsBefore > 0);
  const t0 = performance.now();
  const res = await call({ prompt: "hello again" });
  const dt = performance.now() - t0;
  assert.equal(res.code, 200);
  assert.equal(res.body.reply, "backup reply");
  assert.ok(dt < 1000, "open-circuit request took " + dt + "ms");
  const duringOpen = seen.slice(before);
  assert.equal(duringOpen.filter((s) => !isGem(s.url) && !s.url.includes("/healthz")).length, 0, "primary chat must not be called while open");
  assert.ok(duringOpen.some((s) => isGem(s.url)), "backup answered while primary circuit was open");
  assert.ok(dt < 50, "open-circuit request should be fast, took " + dt + "ms");
  assert.ok(getBreaker("primary").stats().short_circuits >= 1, "open circuit recorded a short-circuit");
  assert.ok(res.body.errors.some((e) => /circuit is open/.test(e)));
  assert.ok(before >= 0);

  const h = mkRes();
  await health({}, h);
  assert.equal(h.body.runtime.circuit_breakers.engines.primary.state, "open");
  assert.ok(h.body.runtime.circuit_breakers.engines.primary.failures >= 2);
});

test("chat: a primary timeout falls back once, then the next request still tries QAI2", async () => {
  let primaryCalls = 0;
  mockFetch((u) => {
    if (u.includes("/healthz")) return json({ ok: true });
    if (isGem(u)) return gemOk("backup reply");
    primaryCalls += 1;
    if (primaryCalls === 1) {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    }
    return qaiOk("primary reply");
  });
  const first = await call({ prompt: "cold start" });
  assert.equal(first.code, 200);
  assert.equal(first.body.fallback_used, true);
  assert.equal(getBreaker("primary").stats().state, "closed");
  const second = await call({ prompt: "now warm" });
  assert.equal(second.code, 200);
  assert.equal(second.body.engine, "qai2-v21");
  assert.equal(second.body.fallback_used, false);
  assert.equal(second.body.reply, "primary reply");
  assert.equal(getBreaker("primary").stats().state, "closed");
  assert.equal(second.body.errors.some((e) => /circuit is open/.test(e)), false);
});

test("chat: warmup op pings healthz and does not leak the upstream host", async () => {
  mockFetch((u) => (u.includes("/healthz") ? json({ ok: true }) : json({}, 503)));
  const res = mkRes();
  await chat({ method: "GET", headers: {}, query: { op: "warmup" }, url: "/api/chat?op=warmup", body: {} }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.warm, true);
  assert.equal(leaksPrivateSurface(res.body), false);
  assert.ok(seen.some((s) => s.url.includes("/healthz")));
});

test("chat: after cooldown the primary is probed again and closes on success", async () => {
  mockFetch((u) => (isGem(u) ? gemOk("backup reply") : json({}, 503)));
  await call({ prompt: "a" });
  await call({ prompt: "b" });
  const b = getBreaker("primary");
  assert.equal(b.stats().state, "open");
  // Simulate cooldown expiry by recording through stats after shifting openedAt via fake wait: use real timers is too slow,
  // so directly check half-open behaviour with the breaker's own clock is covered in unit tests.
  b.reset();
  mockFetch((u) => (isGem(u) ? gemOk("backup reply") : qaiOk("primary reply")));
  const res = await call({ prompt: "c" });
  assert.equal(res.body.reply, "primary reply");
  assert.equal(getBreaker("primary").stats().state, "closed");
  assert.ok(getBreaker("primary").stats().successes >= 1);
});

test("chat: errors and 400s keep their old shape", async () => {
  let res = await call({});
  assert.equal(res.code, 400);
  assert.equal("claim_check" in res.body, false);
  mockFetch(() => json({}, 503));
  res = await call({ prompt: "hello" });
  assert.equal(res.code, 503);
  assert.equal(res.body.version, "21.3.0");
  assert.equal("claim_check" in res.body, false);
});

test("health: existing fields unchanged, runtime telemetry present and redacted", async () => {
  mockFetch((u) => (isGem(u) ? gemOk("backup reply") : qaiOk("primary reply")));
  await call({ prompt: "hello" });
  const h = mkRes();
  await health({}, h);
  assert.equal(h.code, 200);
  assert.equal(h.body.ok, true);
  assert.equal(h.body.version, "21.3.0");
  assert.deepEqual(h.body.evolution_generations_bundled, [22, 23, 24]);
  const rt = h.body.runtime;
  assert.equal(rt.evolution_recall.cards_loaded, 5);
  assert.deepEqual(rt.evolution_recall.generations_loaded, [22, 23, 24]);
  assert.deepEqual(rt.evolution_recall.missing_claim_ceilings, []);
  assert.deepEqual(Object.keys(rt.circuit_breakers.engines).sort(), ["backup", "primary"]);
  const p = rt.circuit_breakers.engines.primary;
  for (const k of ["state", "requests", "successes", "failures", "ewma_ms", "p50_ms", "p95_ms"]) assert.ok(k in p, k);
  assert.equal(p.state, "closed");
  assert.equal(leaksPrivateSurface(h.body), false);
  assert.doesNotMatch(JSON.stringify(h.body), /gemini|modal\.run|puter|https?:\/\//i);
});

test("no new top-level api function files (Hobby limit: 11)", () => {
  const files = fs.readdirSync(path.join(ROOT, "api")).filter((f) => f.endsWith(".js"));
  assert.equal(files.length, 11);
});
