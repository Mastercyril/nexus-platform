import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBundledCodexCards, recallCodexForPrompt } from "../api/_lib/codex-recall.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

test("audited Codex cards carry the verified math and physics ceilings", () => {
  const cards = Object.fromEntries(loadBundledCodexCards().cards.map((c) => [c.id, c]));
  assert.match(cards["bc-04"].claim_ceiling, /2\.825 x 10\^-5/);
  assert.match(cards["bc-05"].claim_ceiling, /Im\[ln V\] = 0/);
  assert.match(cards["bc-06"].insight, /878\.3 \+\/- 0\.4 s/);
  assert.match(cards["bc-07"].insight, /5\.76 sigma/);
  assert.match(cards["bc-08"].insight, /116592046 - 116591810/);
  assert.match(cards["bc-09"].insight, /116592105 x 10\^-11/);
  assert.match(cards["bc-12"].claim_ceiling, /zeta = 1\/sqrt\(5\)/);
  assert.match(cards["px-02"].claim_ceiling, /Bloch polar angle is twice/);
  assert.match(cards["px-12"].insight, /2\.26833 x 10\^-4/);
});

test("page-chat recall path can load the canonical QSAM mint from the same bank", () => {
  const recall = recallCodexForPrompt("What is the canonical QSAM mint address?");
  assert.equal(recall.triggered, true);
  assert.ok(recall.cards.some((c) => c.id === "qs-01"));
  assert.match(recall.block, /48YZxAUXFcEG14kEWHyBBaEx1gabprkXxQsz2ViuPZPN/);
  assert.match(recall.block, /Claim ceiling:/);
});

test("WordPress archive shard uses the live research-archive URL", () => {
  const index = readFileSync(join(ROOT, "qai2-codex-evolve/wordpress-memory/codex-memory-bank.html"), "utf8");
  const manifest = readFileSync(join(ROOT, "qai2-codex-evolve/wordpress-memory/manifest.json"), "utf8");
  assert.match(index, /https:\/\/13thchamberllc.com\/codex-memory-research-archive\//);
  assert.doesNotMatch(index, /codex-memory-perplexity-archive/);
  assert.match(manifest, /codex-memory-research-archive/);
  const archive = readFileSync(join(ROOT, "qai2-codex-evolve/wordpress-memory/codex-memory-research-archive.html"), "utf8");
  assert.match(archive, /2\.26833/);
});
