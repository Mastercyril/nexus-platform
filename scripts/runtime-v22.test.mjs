import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  ClaimCeilingMemory,
  VISITOR_CLAIM_CEILING,
  distributionEntropyBits,
  isClaimCeilingPresent,
  retentionScore,
  sha256Id,
} from "../api/_lib/claim-ceiling-memory.mjs";
import {
  MIN_NEGENTROPY,
  chooseRoute,
  normalizedNegentropy,
  routeMemory,
  shannonEntropy,
} from "../api/_lib/negentropy-router.mjs";
import {
  gatedFactsFromRecord,
  learnFrom,
  memoryPreamble,
  recallFor,
  recallGraphFor,
} from "../api/_lib/recall.mjs";
import { memoryMap, hashSecret } from "../api/_lib/private-store.mjs";
import { recallForPrompt, _setEvolutionCardsForTest, refreshEvolutionCardsFromDisk } from "../api/_lib/evolution-recall.mjs";
import chat from "../api/chat.js";

test("SHA-256 content IDs match the v22 title/insight/source digest", () => {
  const a = sha256Id("Title", "Insight text", "src");
  const expect = createHash("sha256").update("Title\nInsight text\nsrc", "utf8").digest("hex");
  assert.equal(a.length, 64);
  assert.equal(a, expect);
  assert.equal(a, sha256Id(" Title ", "Insight text ", "src"));
  assert.notEqual(a, sha256Id("Title", "Other insight", "src"));
});

test("claim_ceiling gate quarantines empty ceilings and strict mode refuses them", () => {
  const mem = new ClaimCeilingMemory();
  const active = mem.ingest({ title: "A", topic: "T", insight: "i", claim_ceiling: "Does not prove X." });
  const blank = mem.ingest({ title: "B", topic: "T", insight: "j", claim_ceiling: "   " });
  const none = mem.ingest({ title: "C", topic: "T", insight: "k", claim_ceiling: null });
  assert.equal(active.status, "active");
  assert.equal(blank.status, "quarantined");
  assert.equal(none.status, "quarantined");
  assert.deepEqual(mem.stats(), { active_count: 1, quarantined_count: 2 });
  assert.equal(isClaimCeilingPresent(""), false);
  assert.equal(isClaimCeilingPresent("Does not prove X."), true);
  assert.throws(
    () => new ClaimCeilingMemory({ strict: true }).ingest({ title: "D", topic: "T", insight: "k", claim_ceiling: "" }),
    /missing required claim_ceiling/,
  );
});

test("Shannon-entropy-weighted retention decays focused hits slower than noisy hits", () => {
  const focused = {
    age_days: 5,
    topic_hits: { Q: 20 },
    base_weight: 1,
  };
  const noisy = {
    age_days: 5,
    topic_hits: { Q: 5, C: 5, M: 5, E: 5 },
    base_weight: 1,
  };
  assert.equal(distributionEntropyBits({ Q: 5, C: 5, M: 5, E: 5 }), 2);
  assert.ok(Math.abs(retentionScore(focused, 0.1) - Math.exp(-0.1 * 5)) < 1e-12);
  assert.ok(Math.abs(retentionScore(noisy, 0.1) - Math.exp(-0.1 * 2 * 5)) < 1e-12);
  assert.ok(retentionScore(focused, 0.1) > retentionScore(noisy, 0.1));

  const mem = new ClaimCeilingMemory({ decayRate: 0.1 });
  const f = mem.ingest({ title: "f", topic: "Q", insight: "i", claim_ceiling: "c", age_days: 5, topic_hits: { Q: 20 } });
  const n = mem.ingest({
    title: "n",
    topic: "Q",
    insight: "j",
    claim_ceiling: "c",
    age_days: 5,
    topic_hits: { Q: 5, C: 5, M: 5, E: 5 },
  });
  const removed = mem.prune(0.5);
  assert.ok(removed.includes(n.entry_id));
  assert.ok(!removed.includes(f.entry_id));
});

test("normalized negentropy math and advisory routes", () => {
  assert.equal(shannonEntropy([1, 1, 1, 1]), 2);
  assert.equal(normalizedNegentropy([1, 1, 1, 1]), 0);
  assert.equal(normalizedNegentropy([1, 0, 0, 0]), 1);
  const h = -(0.75 * Math.log2(0.75) + 0.25 * Math.log2(0.25));
  assert.ok(Math.abs(normalizedNegentropy([3, 1]) - (1 - h)) < 1e-12);
  assert.equal(chooseRoute([0.92, 0.04, 0.02, 0.02]).target, "primary-qai2");
  assert.equal(chooseRoute([0.26, 0.25, 0.25, 0.24]).target, "fallback-cloud");
  assert.equal(chooseRoute([1, 0], { primaryAvailable: false }).target, "fallback-cloud");
  assert.equal(chooseRoute([1, 0], { hasMedia: true }).target, "multimodal-cloud");
  assert.equal(MIN_NEGENTROPY, 0.25);
  for (const bad of [[], [-1, 2], [Number.NaN, 1]]) {
    assert.throws(() => normalizedNegentropy(bad));
  }
});

test("routeMemory flags multi-fact recalls when normalized negentropy is below 0.25", () => {
  assert.equal(routeMemory([]).decision, "no-memory");
  assert.equal(routeMemory([{ relevance: 3 }]).decision, "inject");
  assert.equal(routeMemory([{ relevance: 5 }, { relevance: 0.2 }]).decision, "inject");
  const flat = routeMemory([{ relevance: 1 }, { relevance: 1 }, { relevance: 1 }]);
  assert.equal(flat.decision, "inject-uncertain");
  assert.equal(flat.uncertain, true);
  assert.ok(flat.negentropy < 0.25);
});

test("legacy visitor facts get SHA-256 IDs and a default claim ceiling; empty ceilings stay quarantined", () => {
  const now = Date.now();
  const rec = {
    facts: [
      "My name is Joseph",
      { text: "Unbounded claim with no ceiling", claim_ceiling: "" },
      { text: "Grounded card", claim_ceiling: "Does not prove hardware advantage.", title: "Grounded card", insight: "Grounded card", source: "notes" },
    ],
    factMeta: {},
  };
  const gated = gatedFactsFromRecord(rec, { now });
  assert.ok(gated.facts.includes("My name is Joseph"));
  assert.ok(gated.facts.includes("Grounded card"));
  assert.ok(!gated.facts.includes("Unbounded claim with no ceiling"));
  assert.equal(gated.quarantined.length, 1);
  const named = gated.entries.find((e) => e.text === "My name is Joseph");
  assert.equal(named.entry_id.length, 64);
  assert.equal(named.claim_ceiling, VISITOR_CLAIM_CEILING);
});

test("decayed visitor facts drop out of recall when retention falls below 0.25", () => {
  const now = Date.now();
  const text = "I live in Austin";
  const id = sha256Id(text, text, "visitor");
  const rec = {
    facts: [text],
    factMeta: {
      [id]: {
        content_id: id,
        claim_ceiling: VISITOR_CLAIM_CEILING,
        created_at: now - 200 * 86400000,
        topic_hits: { visitor: 1 },
      },
    },
  };
  const gated = gatedFactsFromRecord(rec, { now });
  assert.deepEqual(gated.facts, []);
});

test("memory preamble flags uncertain multi-fact recall", () => {
  const pre = memoryPreamble(["My name is Joseph", "I live in Austin", "I work on QSAM"], [], {
    uncertain: true,
    negentropy: 0.01,
  });
  assert.match(pre, /Memory match uncertain/);
  assert.match(pre, /0\.010/);
  assert.match(pre, /<recalled_context>/);
  const calm = memoryPreamble(["My name is Joseph"], ["First QSAM run"]);
  assert.doesNotMatch(calm, /Memory match uncertain/);
});

test("evolution recall attaches content IDs and can mark uncertain multi-card matches", async () => {
  try {
    _setEvolutionCardsForTest([
      ["2026-12-22", [
        { id: "a", date: "2026-12-22", topic: "EVOLUTION", title: "Latch selective evolution alpha", insight: "Latch selective evolution framework for agents.", keywords: ["latch", "selective", "evolution"], ceiling: "Research lead only." },
        { id: "b", date: "2026-12-22", topic: "EVOLUTION", title: "Latch selective evolution beta", insight: "Latch selective evolution framework for agents.", keywords: ["latch", "selective", "evolution"], ceiling: "Research lead only." },
      ]],
    ]);
    const r = recallForPrompt("What is the Latch selective evolution framework?");
    assert.equal(r.triggered, true);
    for (const c of r.cards) assert.equal(String(c.content_id || "").length, 64);
    if (r.cards.length > 1 && r.memory_route.uncertain) {
      assert.match(r.block, /memory match uncertain/);
    }
  } finally {
    _setEvolutionCardsForTest(null);
    await refreshEvolutionCardsFromDisk();
  }
});

function identity() {
  return { code: "a".repeat(32), secret: "b".repeat(64) };
}

test("recallGraphFor quarantines empty ceilings and learnFrom writes content-addressed metadata", async () => {
  const io = memoryMap();
  const { code, secret } = identity();
  await io.put(`nexus-private/${code}/record.json`, {
    version: 23,
    secretHash: hashSecret(secret),
    facts: [
      "My name is Joseph",
      { text: "I prefer unbounded claims", claim_ceiling: "" },
    ],
    entries: [],
    episodes: [],
    evolve: [],
    qlinkNotes: [],
    qlinkUsage: { day: "", count: 0 },
    updatedAt: Date.now(),
  });
  const graph = await recallGraphFor(code, secret, "What is my name Joseph?", io);
  assert.ok(graph.facts.includes("My name is Joseph"));
  assert.ok(!graph.facts.includes("I prefer unbounded claims"));
  assert.equal(graph.quarantined, 1);

  const learned = await learnFrom(code, secret, "Remember that I work on QSAM circuits.", { engine: "qai2-v21" }, io);
  assert.equal(learned.saved, true);
  const stored = await io.get(`nexus-private/${code}/record.json`);
  const ids = Object.keys(stored.factMeta || {});
  assert.ok(ids.length >= 1);
  assert.ok(ids.every((id) => id.length === 64));
  const recalled = await recallFor(code, secret, io);
  assert.ok(recalled.some((f) => /QSAM/i.test(f)));
});

function mkRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.send = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
}

test("multimodal chat still routes attachments to the vision path", async () => {
  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const realFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = "test-key-not-real";
  globalThis.fetch = async (url) => {
    if (String(url).includes("generativelanguage")) {
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "The image is red." }] } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("{}", { status: 500 });
  };
  try {
    const res = mkRes();
    await chat({ method: "POST", headers: {}, query: {}, url: "/api/chat", body: { prompt: "What color is this?", images: [PNG] } }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.multimodal, true);
    assert.equal(res.body.engine, "gemini-multimodal");
    assert.equal(res.body.reply, "The image is red.");
    assert.equal(res.body.memory_route?.target, "multimodal-cloud");
  } finally {
    globalThis.fetch = realFetch;
  }
});
