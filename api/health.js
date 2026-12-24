import { publicHealth, redactPublic } from "./_lib/public-surface.mjs";
import { evolutionRecallStats } from "./_lib/evolution-recall.mjs";
import { breakerTelemetry, getBreaker } from "./_lib/circuit-breaker.mjs";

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
  let circuit_breakers;
  try {
    circuit_breakers = breakerTelemetry();
  } catch {
    circuit_breakers = { engines: {} };
  }
  return redactPublic({ evolution_recall, circuit_breakers });
}

export default function handler(_req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.status(200).json({ ...publicHealth(process.env), runtime: runtimeTelemetry() });
}
