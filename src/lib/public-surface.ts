/**
 * Public responses. Booleans and the display name only.
 * No backup hosts, notebook paths, Modal URLs, or model tags.
 */

const FORBIDDEN = /modal\.run|colab|https?:\/\/|gemini-[a-z0-9]|josephdougherty|notebook|puter\.(com|site|work)|13thchamberllc\.com/i;

export function publicHealth(env: Record<string, string | undefined> = {}) {
  const gemini = Boolean(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.GEMINI_MEDIA_API_KEY || env.AI_GATEWAY_API_KEY || env.CHAMBER_TOKEN);
  const mirrorOn = /^(1|true|yes|on)$/i.test(String(env.WP_MEMORY_ENABLED || env.WORDPRESS_MEMORY || ""));
  return {
    ok: true as const,
    name: "Nexus",
    version: "21.3.0",
    primary: "QAI2",
    qai2_configured: Boolean(env.QAI2_API_URL || env.QAI2_BASE || env.OLLAMA_HOST),
    backup_configured: gemini,
    notebook_backup_configured: Boolean(env.COLAB_PROXY_URL),
    memory_configured: Boolean(env.BLOB_READ_WRITE_TOKEN || (env.SUPABASE_URL && env.NEXUS_MEMORY_TOKEN && (env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY))),
    memory_mirror_configured: Boolean(mirrorOn && (env.WORDPRESS_APP_PASSWORD || env.WP_APP_PASSWORD || env.WPCOM_TOKEN)),
    qlink_configured: gemini,
    multimodal_supported: gemini,
    evolution_generations_bundled: [22, 23, 24],
  };
}

export function publicLeafValues(value: unknown): string[] {
  if (value == null) return [];
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return [String(value)];
  if (Array.isArray(value)) return value.flatMap(publicLeafValues);
  if (typeof value === "object") return Object.values(value as Record<string, unknown>).flatMap(publicLeafValues);
  return [];
}

export function leaksPrivateSurface(value: unknown): boolean {
  return FORBIDDEN.test(publicLeafValues(value).join("\n"));
}

/** Strip hosts and model tags from anything a public endpoint might echo. */
export function redactPublic<T>(value: T): T {
  if (typeof value === "string") {
    return value
      .replace(/https?:\/\/[^\s"'<>)]+/gi, "[private]")
      .replace(/[a-z0-9-]+\.modal\.run/gi, "[private]")
      .replace(/josephdougherty483\/[a-z0-9._-]+/gi, "QAI2")
      .replace(/gemini-[a-z0-9._-]+/gi, "backup")
      .replace(/colab\.[^\s]+/gi, "[private]")
      .replace(/puter\.(com|site|work)/gi, "[private]") as T;
  }
  if (Array.isArray(value)) return value.map((item) => redactPublic(item)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = redactPublic(item);
    return out as T;
  }
  return value;
}
