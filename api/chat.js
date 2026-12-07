/**
 * Vercel Serverless Function: /api/chat
 * Quantum Nexus v21 Router:
 *   1. Primary: QAI2 v21 API (QAI2_API_URL) OR direct Ollama (OLLAMA_HOST + josephdougherty483/qai2)
 *   2. Automatic Fallback: Google Gemini API (GEMINI_API_KEY)
 */

const DEFAULT_OLLAMA_MODEL = process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";
const DEEP_OLLAMA_MODEL = process.env.QAI2_DEEP_MODEL || process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";
function pickChatModel(body) {
  const mode = String(body?.mode || body?.lane || "").toLowerCase();
  if (body?.deep || ["deep","research","math","code","supreme","argon","fable"].includes(mode)) {
    return DEEP_OLLAMA_MODEL;
  }
  return DEFAULT_OLLAMA_MODEL;
}
const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const PRIMARY_TIMEOUT_MS = Number(process.env.QAI2_TIMEOUT_MS || 20000);

const SYSTEM_PROMPT =
  "You are Q — QAI2 XO Alpha Standalone v21 for Quantum Nexus (13th Chamber LLC). " +
  "Be technically precise, concise, and grounded.";

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function extractQai2Reply(data) {
  const reply = data?.reply || data?.message?.content || data?.choices?.[0]?.message?.content;
  return typeof reply === "string" ? reply.trim() : "";
}

async function callQai2Service(prompt, history) {
  const baseUrl = (process.env.QAI2_API_URL || "").replace(/\/$/, "");
  if (!baseUrl) throw new Error("QAI2_API_URL not set");
  const headers = { "Content-Type": "application/json" };
  if (process.env.NEXUS_API_KEY) {
    headers.Authorization = `Bearer ${process.env.NEXUS_API_KEY}`;
  }

  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...(Array.isArray(history) ? history : []),
    { role: "user", content: prompt },
  ];
  const attempts = [
    {
      url: `${baseUrl}/api/chat`,
      body: { model: (typeof requestedModel !== "undefined" && requestedModel) || DEFAULT_OLLAMA_MODEL, messages, stream: false },
    },
    {
      url: `${baseUrl}/v1/chat/completions`,
      body: { model: (typeof requestedModel !== "undefined" && requestedModel) || DEFAULT_OLLAMA_MODEL, messages, stream: false },
    },
    {
      url: `${baseUrl}/api/chat`,
      body: { prompt, history, backend: "qai2" },
    },
  ];
  const errors = [];

  for (const attempt of attempts) {
    try {
      const resp = await fetchWithTimeout(
        attempt.url,
        { method: "POST", headers, body: JSON.stringify(attempt.body) },
        PRIMARY_TIMEOUT_MS
      );
      const raw = await resp.text();
      let data;
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        data = {};
      }
      if (!resp.ok) {
        errors.push(`HTTP ${resp.status}`);
        continue;
      }
      const reply = extractQai2Reply(data);
      if (!reply) {
        errors.push("empty reply");
        continue;
      }
      return { ...data, reply };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "request failed");
    }
  }

  throw new Error(`QAI2 service attempts failed (${errors.join("; ")})`);
}

async function callOllamaDirect(prompt, history) {
  const host = (process.env.OLLAMA_HOST || "").replace(/\/$/, "");
  if (!host) throw new Error("OLLAMA_HOST not set");
  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...(Array.isArray(history) ? history : []),
    { role: "user", content: prompt },
  ];
  const resp = await fetchWithTimeout(
    `${host}/api/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: DEFAULT_OLLAMA_MODEL,
        messages,
        stream: false,
        options: { temperature: 0.85 },
      }),
    },
    PRIMARY_TIMEOUT_MS
  );
  if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}`);
  const data = await resp.json();
  const reply = extractQai2Reply(data);
  if (!reply) throw new Error("Ollama returned empty reply");
  return {
    reply,
    engine: "qai2-ollama",
    model: DEFAULT_OLLAMA_MODEL,
    fallback_used: false,
    version: "21.0.0",
  };
}

async function callGeminiFallback(prompt, history) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not set");
  const contents = [];
  for (const m of Array.isArray(history) ? history : []) {
    if (!m?.content) continue;
    contents.push({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: String(m.content) }],
    });
  }
  contents.push({ role: "user", parts: [{ text: prompt }] });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_GEMINI_MODEL}:generateContent?key=${apiKey}`;
  const resp = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents,
        generationConfig: { temperature: 0.75 },
      }),
    },
    20000
  );
  if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
  const data = await resp.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const reply = parts.map((p) => p.text || "").join("").trim();
  if (!reply) throw new Error("Gemini returned empty reply");
  return {
    reply,
    engine: "gemini-fallback",
    model: DEFAULT_GEMINI_MODEL,
    fallback_used: true,
    version: "21.0.0",
  };
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const messages = Array.isArray(body.messages) ? body.messages : [];
  let prompt = String(body.prompt || body.message || "").trim();
  const history = [];

  for (const m of messages) {
    if (m?.role === "user" && m?.content) prompt = String(m.content).trim();
    if ((m?.role === "user" || m?.role === "assistant") && m?.content) {
      history.push({ role: m.role, content: String(m.content) });
    }
  }
  if (history.length && history[history.length - 1].role === "user" && history[history.length - 1].content === prompt) {
    history.pop();
  }
  if (!prompt) return res.status(400).json({ error: "prompt or messages required" });

  const errors = [];

  // 1. Primary: hosted QAI2 v21 service (includes Q-Tokens, QLink, S-Route, Gen-6 evolution)
  if (process.env.QAI2_API_URL) {
    try {
      const out = await callQai2Service(prompt, history);
      return res.status(200).json({ ...out, errors });
    } catch (err) {
      errors.push(`qai2-service: ${err.message}`);
    }
  }

  // 2. Primary direct: Ollama josephdougherty483/qai2
  if (process.env.OLLAMA_HOST) {
    try {
      const out = await callOllamaDirect(prompt, history);
      return res.status(200).json({ ...out, errors });
    } catch (err) {
      errors.push(`ollama-direct: ${err.message}`);
    }
  }

  // 3. Automatic Fallback: Gemini
  try {
    const out = await callGeminiFallback(prompt, history);
    return res.status(200).json({ ...out, errors });
  } catch (err) {
    errors.push(`gemini-fallback: ${err.message}`);
    return res.status(503).json({
      error: "All chat engines unavailable (QAI2 primary and Gemini fallback failed)",
      version: "21.0.0",
      errors,
    });
  }
}
