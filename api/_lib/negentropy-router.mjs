/**
 * Runtime v22 negentropy router (Node port of negentropy_router.py).
 *
 * Normalized negentropy J = 1 - H(p) / log2(K) over candidate scores.
 * J = 1: concentrated / high certainty. J = 0: uniform / maximum uncertainty.
 *
 * Chat routing stays backward-compatible: media still takes the existing
 * multimodal path in api/chat.js. chooseRoute is advisory metadata and a
 * helper for tests; it does not replace the live handler.
 */

export const MIN_NEGENTROPY = 0.25;

function normalize(scores) {
  if (!Array.isArray(scores) || scores.length === 0) {
    throw new Error("scores must be non-empty");
  }
  const nums = scores.map((s) => Number(s));
  if (nums.some((s) => s < 0 || Number.isNaN(s) || !Number.isFinite(s))) {
    throw new Error("scores must be finite and non-negative");
  }
  const total = nums.reduce((a, b) => a + b, 0);
  if (total <= 0) return nums.map(() => 1 / nums.length);
  return nums.map((s) => s / total);
}

export function shannonEntropy(scores) {
  const probs = normalize(scores);
  if (probs.length <= 1) return 0;
  return -probs.reduce((h, p) => (p > 0 ? h + p * Math.log2(p) : h), 0);
}

export function normalizedNegentropy(scores) {
  const probs = normalize(scores);
  const k = probs.length;
  if (k <= 1) return 1;
  const maxH = Math.log2(k);
  const j = 1 - shannonEntropy(probs) / maxH;
  return Math.max(0, Math.min(1, j));
}

export function chooseRoute(
  scores,
  { hasMedia = false, primaryAvailable = true, minNegentropy = MIN_NEGENTROPY } = {},
) {
  if (hasMedia) {
    return {
      target: "multimodal-cloud",
      negentropy: 1,
      entropy_bits: 0,
      reason: "multimodal payload detected; route directly to the multimodal model",
    };
  }
  const h = shannonEntropy(scores);
  const j = normalizedNegentropy(scores);
  if (!primaryAvailable) {
    return {
      target: "fallback-cloud",
      negentropy: j,
      entropy_bits: h,
      reason: "primary QAI2/Ollama endpoint unavailable",
    };
  }
  if (j >= minNegentropy) {
    return {
      target: "primary-qai2",
      negentropy: j,
      entropy_bits: h,
      reason: `primary certainty ${j.toFixed(3)} >= threshold ${minNegentropy.toFixed(3)}`,
    };
  }
  return {
    target: "fallback-cloud",
    negentropy: j,
    entropy_bits: h,
    reason: `primary certainty ${j.toFixed(3)} < threshold ${minNegentropy.toFixed(3)}; escalating to fallback`,
  };
}

/**
 * Uncertainty check over recalled fact/card relevance scores.
 * One hit is always certain. Several similarly weak hits (J < 0.25) are flagged.
 */
export function routeMemory(facts, minNegentropy = MIN_NEGENTROPY) {
  const list = Array.isArray(facts) ? facts : [];
  if (!list.length) return { decision: "no-memory", negentropy: 0, uncertain: false };
  if (list.length === 1) return { decision: "inject", negentropy: 1, uncertain: false };
  const scores = list.map((f) => Math.max(0, Number(f?.relevance ?? f?.score ?? 0) || 0));
  const j = normalizedNegentropy(scores);
  const uncertain = j < minNegentropy;
  return {
    decision: uncertain ? "inject-uncertain" : "inject",
    negentropy: Math.round(j * 10000) / 10000,
    uncertain,
  };
}
