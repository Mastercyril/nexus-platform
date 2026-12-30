// src/lib/public-surface.ts
var FORBIDDEN = /modal\.run|colab|https?:\/\/|gemini-[a-z0-9]|josephdougherty|notebook|puter\.(com|site|work)|13thchamberllc\.com/i;
function publicHealth(env = {}) {
  const gemini = Boolean(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.GEMINI_MEDIA_API_KEY || env.AI_GATEWAY_API_KEY || env.CHAMBER_TOKEN);
  const mirrorOn = /^(1|true|yes|on)$/i.test(String(env.WP_MEMORY_ENABLED || env.WORDPRESS_MEMORY || ""));
  return {
    ok: true,
    name: "Nexus",
    version: "21.3.0",
    primary: "QAI2",
    qai2_configured: Boolean(env.QAI2_API_URL || env.QAI2_BASE || env.OLLAMA_HOST),
    backup_configured: gemini,
    notebook_backup_configured: Boolean(env.COLAB_PROXY_URL),
    memory_configured: Boolean(env.BLOB_READ_WRITE_TOKEN || env.SUPABASE_URL && env.NEXUS_MEMORY_TOKEN && (env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY)),
    memory_mirror_configured: Boolean(mirrorOn && (env.WORDPRESS_APP_PASSWORD || env.WP_APP_PASSWORD || env.WPCOM_TOKEN)),
    qlink_configured: gemini,
    multimodal_supported: gemini,
    evolution_generations_bundled: [22, 23, 24]
  };
}
function publicLeafValues(value) {
  if (value == null) return [];
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return [String(value)];
  if (Array.isArray(value)) return value.flatMap(publicLeafValues);
  if (typeof value === "object") return Object.values(value).flatMap(publicLeafValues);
  return [];
}
function leaksPrivateSurface(value) {
  return FORBIDDEN.test(publicLeafValues(value).join("\n"));
}
function redactPublic(value) {
  if (typeof value === "string") {
    return value.replace(/https?:\/\/[^\s"'<>)]+/gi, "[private]").replace(/[a-z0-9-]+\.modal\.run/gi, "[private]").replace(/josephdougherty483\/[a-z0-9._-]+/gi, "QAI2").replace(/gemini-[a-z0-9._-]+/gi, "backup").replace(/colab\.[^\s]+/gi, "[private]").replace(/puter\.(com|site|work)/gi, "[private]");
  }
  if (Array.isArray(value)) return value.map((item) => redactPublic(item));
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = redactPublic(item);
    return out;
  }
  return value;
}
export {
  leaksPrivateSurface,
  publicHealth,
  publicLeafValues,
  redactPublic
};
