import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadBundledCodexCards,
  recallCodexForPrompt,
  parseCodexPage,
  syncCodexMemoryBank,
  _setCodexCardsForTest,
  loadCodexCards,
} from "../api/_lib/codex-recall.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

test("bundled knowledge bank has 42 breakthrough cards plus verified system cards", () => {
  const breakthrough = JSON.parse(readFileSync(join(ROOT, "qai2-codex-evolve/knowledge/breakthrough_codex_cards.json"), "utf8"));
  assert.equal(breakthrough.cards.length, 42);
  for (const card of breakthrough.cards) assert.ok(String(card.claim_ceiling || "").trim(), card.id);
  const loaded = loadBundledCodexCards();
  assert.equal(loaded.quarantined.length, 0);
  assert.ok(loaded.cards.length >= 42);
  assert.ok(loaded.cards.some((c) => c.id === "bc-28"));
  assert.ok(loaded.cards.some((c) => c.id === "uc-01"));
  assert.ok(loaded.cards.some((c) => c.id === "qs-01"));
  assert.ok(loaded.cards.some((c) => c.id === "aa-01"));
  assert.ok(loaded.cards.some((c) => c.id === "qt-01"));
  assert.ok(loaded.cards.some((c) => c.id === "nx-01"));
});

test("claim_ceiling gate quarantines cards with empty ceilings", () => {
  _setCodexCardsForTest([
    { id: "ok", title: "Good card", insight: "A grounded insight about figure-eight knot encoding.", claim_ceiling: "Proposal only." },
    { id: "bad", title: "Bad card", insight: "Unbounded claim without a ceiling.", claim_ceiling: "" },
  ]);
  const loaded = loadCodexCards();
  assert.equal(loaded.cards.some((c) => c.id === "ok"), true);
  assert.equal(loaded.cards.some((c) => c.id === "bad"), false);
  assert.ok(loaded.quarantined.includes("bad"));
  _setCodexCardsForTest(null);
});

test("recall keeps oncology non-clinical and trading non-financial ceilings", () => {
  _setCodexCardsForTest(null);
  const onc = recallCodexForPrompt("oncology cure-rate simulation clinical evidence");
  assert.equal(onc.triggered, true);
  assert.ok(onc.cards.some((c) => /never be repeated as medical or financial facts/i.test(c.claim_ceiling) || /non-clinical/i.test(c.claim_ceiling)));
  const qsam = recallCodexForPrompt("canonical QSAM token mint supply");
  assert.equal(qsam.triggered, true);
  const mint = qsam.cards.find((c) => c.id === "qs-01") || loadCodexCards().cards.find((c) => c.id === "qs-01");
  assert.match(mint.insight, /48YZxAUXFcEG14kEWHyBBaEx1gabprkXxQsz2ViuPZPN/);
  assert.match(mint.claim_ceiling, /not financial advice/i);
});

test("muon g-2 card keeps exact WP25 WP20 and world-average figures", () => {
  const card = loadBundledCodexCards().cards.find((c) => c.id === "uc-01");
  assert.ok(card);
  assert.match(card.insight, /116592071\.5/);
  assert.match(card.insight, /116591810/);
  assert.match(card.insight, /116592033/);
  assert.match(card.insight, /0\.605 sigma/);
  assert.match(card.claim_ceiling, /does NOT prove any knot-topology or Universal Codex mechanism/);
});

test("wordpress parser reads bundled shard HTML and sync stays on origin", async () => {
  const html = readFileSync(join(ROOT, "qai2-codex-evolve/wordpress-memory/codex-memory-core-framework.html"), "utf8");
  const parsed = parseCodexPage(html);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.cards.length, 6);
  const index = readFileSync(join(ROOT, "qai2-codex-evolve/wordpress-memory/codex-memory-bank.html"), "utf8");
  const pages = {
    "https://13thchamberllc.com/codex-memory-bank/": index,
    "https://13thchamberllc.com/codex-memory-core-framework/": html,
    "https://13thchamberllc.com/codex-memory-muon-navier-stokes/": readFileSync(join(ROOT, "qai2-codex-evolve/wordpress-memory/codex-memory-muon-navier-stokes.html"), "utf8"),
    "https://13thchamberllc.com/codex-memory-ibm-hardware-qbinary/": readFileSync(join(ROOT, "qai2-codex-evolve/wordpress-memory/codex-memory-ibm-hardware-qbinary.html"), "utf8"),
    "https://13thchamberllc.com/codex-memory-protocols-boundaries/": readFileSync(join(ROOT, "qai2-codex-evolve/wordpress-memory/codex-memory-protocols-boundaries.html"), "utf8"),
    "https://13thchamberllc.com/codex-memory-perplexity-archive/": readFileSync(join(ROOT, "qai2-codex-evolve/wordpress-memory/codex-memory-perplexity-archive.html"), "utf8"),
  };
  const summary = await syncCodexMemoryBank({
    url: "https://13thchamberllc.com/codex-memory-bank/",
    strict: true,
    fetcher: async (url) => {
      const key = url.endsWith("/") ? url : url + "/";
      if (!pages[key] && !pages[url]) throw new Error("missing " + url);
      return pages[key] || pages[url];
    },
  });
  assert.equal(summary.errors.length, 0);
  assert.equal(summary.cards_found, 42);
  assert.equal(summary.quarantined, 0);
});

test("nexus-facing knowledge files avoid banned third-party branding", () => {
  const files = [
    "qai2-codex-evolve/knowledge/nexus-systems-cards.json",
    "qai2-codex-evolve/knowledge/codex-memory-bank-master-index.md",
    "src/lib/codex/muon-g2-benchmark.ts",
    "src/lib/prompts.ts",
    "api/_lib/codex-recall.mjs",
  ];
  for (const file of files) {
    const low = readFileSync(join(ROOT, file), "utf8").toLowerCase();
    for (const brand of ["puter", "tavus", "chatterbox", "hugging face", "huggingface", "perplexity"]) {
      assert.equal(low.includes(brand), false, brand + " in " + file);
    }
  }
});
