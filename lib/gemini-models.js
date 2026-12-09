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

/** @param {unknown} preferred */
export function orderedGeminiModels(preferred) {
  const list = [...GEMINI_MODEL_FALLBACK];
  const pref = String(preferred || "").trim();
  if (looksLikeGeminiModel(pref) && !list.includes(pref) && !RETIRED_PREFERRED.has(pref)) list.unshift(pref);
  return list;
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
