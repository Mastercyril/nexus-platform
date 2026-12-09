import { geminiKeyFromEnv, orderedGeminiModels } from "../lib/gemini-models.js";

export default function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.status(200).json({
    ok: true,
    name: "quantum-nexus-v21",
    version: "21.2.0",
    primary_model: process.env.OLLAMA_MODEL || process.env.QAI2_MODEL || "josephdougherty483/qai2",
    qai2_service_configured: Boolean(process.env.QAI2_API_URL || process.env.QAI2_BASE),
    ollama_direct_configured: Boolean(process.env.OLLAMA_HOST),
    gemini_fallback_configured: Boolean(geminiKeyFromEnv(process.env) || process.env.AI_GATEWAY_API_KEY || process.env.CHAMBER_TOKEN),
    fallback_model: orderedGeminiModels(process.env.GEMINI_MODEL)[0],
    colab_backup_configured: Boolean(process.env.COLAB_PROXY_URL),
    colab_notebook: process.env.COLAB_NOTEBOOK_URL || null,
    grok_bot_configured: true,
    grok_bot_model: process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2",
    astra_supreme_configured: false,
    astra_deep_assist: true,
    astra_path_retired: false,
    qai2_deep_model: process.env.QAI2_DEEP_MODEL || process.env.QAI2_MODEL || "josephdougherty483/qai2",
    memory_blob_configured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
    wordpress_memory_configured: Boolean(process.env.WORDPRESS_APP_PASSWORD || process.env.WP_APP_PASSWORD || process.env.WPCOM_TOKEN),
    wordpress_url: process.env.WORDPRESS_URL || "https://13thchamberllc.com",
    mcp_endpoint: "/api/mcp",
    agent_endpoint: "/api/agent",
    evolve_endpoint: "/api/evolve",
  });
}
