import test from "node:test";
import assert from "node:assert/strict";
import {
  knowledgeContextBlock,
  localEmbedding,
  recallKnowledge,
  recallKnowledgeHits,
} from "../api/_lib/durable-features.mjs";

test("localEmbedding returns a normalized 64-dim vector string", () => {
  const vecStr = localEmbedding("Universal Codex Pi QSAM quantum hardware");
  assert.ok(vecStr.startsWith("[") && vecStr.endsWith("]"));
  const nums = vecStr.slice(1, -1).split(",").map(Number);
  assert.equal(nums.length, 64);
  const norm = Math.sqrt(nums.reduce((s, n) => s + n * n, 0));
  assert.ok(Math.abs(norm - 1) < 0.01, `expected unit norm, got ${norm}`);
});

test("knowledgeContextBlock formats Drive and Notion citations safely", () => {
  assert.equal(knowledgeContextBlock([]), "");
  const block = knowledgeContextBlock([
    {
      id: "drive:abc:c0",
      title: "QLang Runtime Paper",
      body: "Benchmarks on <script>ibm_kingston</script>.",
      source: "drive",
      url: "https://drive.google.com/file/d/abc/view",
      updated: "2026-12-30T22:00:00Z",
      score: 0.62,
    },
    {
      id: "notion:xyz:c0",
      title: "Universal Codex Pi",
      body: "Fibonacci figure-eight knot structure.",
      source: "notion",
      url: "https://app.notion.com/p/xyz",
      updated: "2026-12-29T10:00:00Z",
      score: 0.58,
    },
  ]);
  assert.ok(block.includes("[Drive: QLang Runtime Paper]"));
  assert.ok(block.includes("[Notion: Universal Codex Pi]"));
  assert.ok(!block.includes("<script>"));
  assert.ok(block.includes("&lt;script&gt;"));
});

test("recallKnowledgeHits and recallKnowledge gracefully fall back when unconfigured", async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_ANON_KEY;
  const prevTok = process.env.NEXUS_MEMORY_TOKEN;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_ANON_KEY;
  delete process.env.NEXUS_MEMORY_TOKEN;
  try {
    const hits = await recallKnowledgeHits("Universal Codex Pi");
    const lines = await recallKnowledge("Universal Codex Pi");
    assert.deepEqual(hits, []);
    assert.deepEqual(lines, []);
  } finally {
    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
    if (prevKey !== undefined) process.env.SUPABASE_ANON_KEY = prevKey;
    if (prevTok !== undefined) process.env.NEXUS_MEMORY_TOKEN = prevTok;
  }
});
