/**
 * Astra MCP bridge — RETIRED for NEXUS foundation.
 * NEXUS Supreme uses QAI2 deep (josephdougherty483/qai2-qtransform).
 * This module remains only so old imports do not crash; it always throws.
 */

export type AstraResult = {
  text: string;
  engine: "astra-6.2";
  model: string;
  conversation_id?: string;
};

export function astraConfigured() {
  return false;
}

export async function runAstra(_input: {
  prompt: string;
  system?: string;
  conversation_id?: string;
  reasoning_effort?: string;
}): Promise<AstraResult> {
  throw new Error(
    "Astra path retired. Use NEXUS Supreme on QAI2 deep (QAI2_DEEP_MODEL). 13th Chamber LLC / NEXUS only.",
  );
}
