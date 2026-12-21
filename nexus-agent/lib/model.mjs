/**
 * QAI2 Ollama is primary. Gemini is the only backup, and only
 * gemini-3.5-flash-lite (or GEMINI_MODEL when that is a gemini id).
 * The Gemini body never includes a temperature field.
 */

const DEFAULT_BASE = "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run";
const DEFAULT_MODEL = "josephdougherty483/qai2";
export const GEMINI_BACKUP_MODEL = "gemini-3.5-flash-lite";

// The Modal host can take over 90s to wake. These fit inside the 300s function limit
// and leave room for the Gemini backup.
export const QAI2_ATTEMPT_TIMEOUT_MS = 150000;
export const QAI2_TOTAL_BUDGET_MS = 240000;
const GEMINI_TIMEOUT_MS = 30000;

/** @param {string | undefined} value @param {number} fallback */
function positiveInt(value, fallback) {
  const n = Number.parseInt(String(value || ""), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const RETIRED_GEMINI = new Set([
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-1.5-flash",
  "gemini-1.5-pro",
  "gemini-pro",
]);

/** @param {Record<string, string | undefined>} env */
export function qai2Bases(env) {
  const bases = [];
  const ollama = String(env.OLLAMA_HOST || "").replace(/\/$/, "");
  const api = String(env.QAI2_BASE || env.QAI2_API_URL || "").replace(/\/$/, "");
  if (ollama) bases.push(ollama);
  if (api && api !== ollama) bases.push(api);
  if (!bases.length) bases.push(DEFAULT_BASE);
  return bases;
}

/** @param {Record<string, string | undefined>} env */
export function qai2Model(env) {
  return String(env.QAI2_MODEL || env.OLLAMA_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

/** @param {Record<string, string | undefined>} env */
export function geminiModel(env) {
  const preferred = String(env.GEMINI_MODEL || "").trim();
  if (/^gemini[-./a-z0-9]/i.test(preferred) && !RETIRED_GEMINI.has(preferred)) return preferred;
  return GEMINI_BACKUP_MODEL;
}

/** @param {Record<string, string | undefined>} env */
export function geminiKey(env) {
  return String(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "").trim();
}

/** @param {{ role: string, content: string }[]} messages @param {number} maxTokens */
export function geminiRequestBody(messages, maxTokens = 2048) {
  const system = messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
  const contents = messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }));
  /** @type {Record<string, unknown>} */
  const body = {
    contents,
    generationConfig: { maxOutputTokens: maxTokens },
  };
  if (system) body.system_instruction = { parts: [{ text: system }] };
  return body;
}

/** @param {string} base @param {string} model @param {{ role: string, content: string }[]} messages */
export function qai2Attempts(base, model, messages) {
  return [
    { url: `${base}/api/chat`, body: { model, stream: false, messages } },
    { url: `${base}/v1/chat/completions`, body: { model, stream: false, messages } },
  ];
}

/** @param {unknown} data */
export function extractText(data) {
  const row = /** @type {any} */ (data) || {};
  const gemini = row.candidates?.[0]?.content?.parts?.map((part) => part?.text || "").join("") || "";
  if (String(gemini).trim()) return String(gemini).trim();
  const openai = row.choices?.[0]?.message?.content || "";
  if (String(openai).trim()) return String(openai).trim();
  const content = row.message?.content ?? row.result?.message?.content ?? row.result?.text ?? row.reply;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) return String(part.text || "");
        return "";
      })
      .join("")
      .trim();
  }
  return "";
}

/**
 * @param {{ role: string, content: string }[]} messages
 * @param {{ env?: Record<string, string | undefined>, fetch?: typeof fetch, timeoutMs?: number }=} deps
 */
export async function complete(messages, deps = {}) {
  const env = deps.env || process.env;
  const fetchImpl = deps.fetch || fetch;
  const timeoutMs = deps.timeoutMs || positiveInt(env.QAI2_TIMEOUT_MS, QAI2_ATTEMPT_TIMEOUT_MS);
  const deadline = Date.now() + (deps.budgetMs || positiveInt(env.QAI2_BUDGET_MS, QAI2_TOTAL_BUDGET_MS));
  const model = qai2Model(env);
  const headers = { "Content-Type": "application/json" };
  if (env.NEXUS_API_KEY) headers.Authorization = `Bearer ${env.NEXUS_API_KEY}`;

  let qaiError = "QAI2 did not answer";
  for (const base of qai2Bases(env)) {
    for (const attempt of qai2Attempts(base, model, messages)) {
      const remaining = deadline - Date.now();
      if (remaining < 1000) break;
      try {
        const res = await fetchImpl(attempt.url, {
          method: "POST",
          headers,
          body: JSON.stringify(attempt.body),
          signal: AbortSignal.timeout(Math.min(timeoutMs, remaining)),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          qaiError = `QAI2 HTTP ${res.status}`;
          continue;
        }
        const text = extractText(data);
        if (!text) {
          qaiError = "QAI2 returned an empty reply";
          continue;
        }
        return { text, engine: "qai2", model };
      } catch {
        qaiError = "QAI2 did not answer";
      }
    }
  }

  const key = geminiKey(env);
  if (!key) {
    throw new Error(`${qaiError}. Gemini backup is off until GEMINI_API_KEY is set.`);
  }
  const backup = geminiModel(env);
  let res;
  try {
    res = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(backup)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(geminiRequestBody(messages)),
        signal: AbortSignal.timeout(deps.timeoutMs || GEMINI_TIMEOUT_MS),
      },
    );
  } catch {
    throw new Error(`${qaiError}. Gemini backup did not answer.`);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403) throw new Error("Gemini backup rejected the key.");
  if (!res.ok) throw new Error(`${qaiError}. Gemini backup did not answer.`);
  const text = extractText(data);
  if (!text) throw new Error(`${qaiError}. Gemini backup returned an empty reply.`);
  return { text, engine: "gemini", model: backup };
}
