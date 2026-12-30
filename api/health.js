import { publicHealth, redactPublic } from "./_lib/public-surface.mjs";
import { evolutionRecallStats, refreshEvolutionCardsFromStore } from "./_lib/evolution-recall.mjs";
import { codexRecallStats, refreshCodexFromWordPress, scheduleCodexSync } from "./_lib/codex-recall.mjs";
import { breakerTelemetry, getBreaker } from "./_lib/circuit-breaker.mjs";
import { MIN_NEGENTROPY } from "./_lib/negentropy-router.mjs";
import { DEFAULT_MIN_RETENTION } from "./_lib/claim-ceiling-memory.mjs";

// Show both chat engines even before this instance has served a chat request.
getBreaker("primary");
getBreaker("backup");

function runtimeTelemetry() {
  let evolution_recall;
  try {
    evolution_recall = evolutionRecallStats();
  } catch {
    evolution_recall = { enabled: false, cards_loaded: 0, quarantined_cards: 0, quarantined_card_ids: [], generations_loaded: [], missing_claim_ceilings: [] };
  }
  let codex_recall;
  try {
    scheduleCodexSync();
    codex_recall = codexRecallStats();
  } catch {
    codex_recall = { enabled: false, cards_loaded: 0, quarantined_cards: 0 };
  }
  let circuit_breakers;
  try {
    circuit_breakers = breakerTelemetry();
  } catch {
    circuit_breakers = { engines: {} };
  }
  return redactPublic({
    evolution_recall,
    codex_recall,
    circuit_breakers,
    runtime_v22: {
      content_addressed_ids: "sha256",
      claim_ceiling_gate: true,
      entropy_weighted_retention: true,
      min_retention: DEFAULT_MIN_RETENTION,
      negentropy_uncertainty_threshold: MIN_NEGENTROPY,
    },
  });
}

export default async function handler(_req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (!process.env.NODE_TEST_CONTEXT && process.env.CODEX_MEMORY_SYNC !== "0") {
    try {
      await Promise.race([
        refreshCodexFromWordPress(),
        new Promise((resolve) => setTimeout(resolve, 8000)),
      ]);
    } catch {
      /* bundled cards remain available */
    }
  }
  try {
    await Promise.race([
      refreshEvolutionCardsFromStore(),
      new Promise((resolve) => setTimeout(resolve, 800)),
    ]);
  } catch {
    /* bundled cards remain available */
  }
  res.status(200).json({ ...publicHealth(process.env), runtime: runtimeTelemetry() });
}
