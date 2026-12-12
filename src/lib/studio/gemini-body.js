/** Studio text models. Hydrogen gets thinking_level. Neither config sends temperature. */

export const STUDIO_MODELS = ["gemini-4-hydrogen", "gemini-3.5-flash-lite"];

/**
 * @param {string} model
 * @param {number} [maxOutputTokens]
 */
export function studioGenerationConfig(model, maxOutputTokens = 2048) {
  /** @type {{ maxOutputTokens: number, thinking_level?: string }} */
  const config = { maxOutputTokens };
  if (String(model).includes("hydrogen")) config.thinking_level = "LOW";
  return config;
}
