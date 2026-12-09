/**
 * Ordered Gemini text models. The first id that answers wins.
 * A GEMINI_MODEL value is a model id only when it starts with "gemini".
 * Anything else is never placed in the model path (that would leak a mis-filed secret).
 */

export const GEMINI_MODEL_FALLBACK = [
  "gemini-3.5-flash-lite",
  "gemini-flash-latest",
  "gemini-flash-lite-latest",
  "gemini-2.5-flash-lite",
];

/** @param {unknown} value */
export function looksLikeGeminiModel(value) {
  return /^gemini[-./a-z0-9]/i.test(String(value || "").trim());
}

/** Retired ids must not jump ahead of the working list. */
const RETIRED_PREFERRED = new Set([
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-1.5-flash",
  "gemini-1.5-pro",
  "gemini-pro",
]);

/**
 * GEMINI_MODEL may be one id or a comma-separated fallback list.
 * Retired ids are dropped so they cannot jump ahead of a working model.
 * @param {unknown} preferred
 */
export function orderedGeminiModels(preferred) {
  /** @type {string[]} */
  const front = [];
  for (const part of String(preferred || "").split(",")) {
    const pref = part.trim();
    if (!looksLikeGeminiModel(pref) || RETIRED_PREFERRED.has(pref) || front.includes(pref)) continue;
    front.push(pref);
  }
  const rest = GEMINI_MODEL_FALLBACK.filter((model) => !front.includes(model));
  return front.length || rest.length ? [...front, ...rest] : [...GEMINI_MODEL_FALLBACK];
}

/**
 * Gemini 3.5 lite rejects a conversation that ends on a model turn.
 * @param {Array<{ role?: string, parts?: unknown[] }> | unknown} contents
 */
export function userEndedContents(contents) {
  const out = Array.isArray(contents) ? contents.filter((turn) => turn && (turn.role === "user" || turn.role === "model")) : [];
  while (out.length && out[out.length - 1].role === "model") out.pop();
  if (!out.length) out.push({ role: "user", parts: [{ text: "Continue." }] });
  return out;
}

/** Sampling params (temperature, topP) are rejected by gemini-3.5-flash-lite. */
/** @param {number} maxOutputTokens */
export function textGenerationConfig(maxOutputTokens) {
  return { maxOutputTokens };
}

/**
 * Readable JSON message. Never the raw upstream status.
 * @param {number} status
 * @param {string} service
 */
export function readableUpstreamError(status, service) {
  const code = Number(status);
  if (code === 401) return `${service} refused the credentials.`;
  if (code === 402) return `${service} has no remaining credit.`;
  if (code === 403) return `${service} refused the request.`;
  if (code === 429) return `${service} is rate-limited. Try again in a moment.`;
  if (code >= 500) return `${service} is temporarily unavailable.`;
  if (code === 400 || code === 404) return `${service} could not use that model.`;
  return `${service} did not answer.`;
}

/**
 * @param {Record<string, string | undefined>} env
 */
export function geminiKeyFromEnv(env) {
  const named = String(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.GEMINI_MEDIA_API_KEY || "").trim();
  if (named) return named;
  const maybe = String(env.GEMINI_MODEL || "").trim();
  if (maybe && !looksLikeGeminiModel(maybe) && maybe.length >= 20) return maybe;
  return "";
}

/** @param {number} status */
export function geminiStatusRetries(status) {
  return status === 400 || status === 403 || status === 404 || status === 429 || status >= 500;
}
