/**
 * Vercel Serverless Function: /api/health
 * Reports QAI2 v21 primary + Gemini fallback wiring status.
 */

export default function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.status(200).json({
    ok: true,
    name: "quantum-nexus-v21",
    version: "21.0.0",
    primary_model: process.env.OLLAMA_MODEL || process.env.QAI2_MODEL || "josephdougherty483/qai2",
    qai2_service_configured: Boolean(process.env.QAI2_API_URL || process.env.QAI2_BASE),
    ollama_direct_configured: Boolean(process.env.OLLAMA_HOST),
    gemini_fallback_configured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    fallback_model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    colab_backup_configured: Boolean(process.env.COLAB_PROXY_URL),
    grok_bot_configured: true,
    grok_bot_model: process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2",
    colab_notebook: process.env.COLAB_NOTEBOOK_URL || null,
  });
}
