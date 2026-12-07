/**
 * QAI dual-model routing — NEXUS / 13th Chamber LLC
 *
 * HOUSE  = josephdougherty483/qai2          (Llama 3.2 ~3.2B — identity, quantum protocols)
 * DEEP   = josephdougherty483/qai2-qtransform  (stronger sibling on Ollama)
 *        or QAI2_DEEP_MODEL override (e.g. Cyril-QAI once hosted on Modal/Ollama)
 *
 * Env:
 *   QAI2_BASE / QAI2_API_URL  — Modal or Ollama OpenAI-compatible base
 *   QAI2_MODEL                — house model id (default qai2)
 *   QAI2_DEEP_MODEL           — deep model id (default qai2-qtransform)
 *   OLLAMA_MODEL              — alias for house if QAI2_MODEL unset
 */

export const QAI2_BASE = (
  process.env.QAI2_BASE ||
  process.env.QAI2_API_URL ||
  "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run"
).replace(/\/$/, "");

export const QAI2_HOUSE_MODEL =
  process.env.QAI2_MODEL ||
  process.env.OLLAMA_MODEL ||
  "josephdougherty483/qai2";

export const QAI2_DEEP_MODEL =
  process.env.QAI2_DEEP_MODEL ||
  "josephdougherty483/qai2-qtransform";

/** Pick model for a lane / mode */
export function resolveQaiModel({ lane, mode, deep, force } = {}) {
  if (force) return force;
  const m = String(mode || "").toLowerCase();
  const l = String(lane || "house").toLowerCase();
  if (
    deep === true ||
    l === "argon" ||
    l === "fable" ||
    l === "carbon" ||
    m === "deep" ||
    m === "research" ||
    m === "math" ||
    m === "code" ||
    m === "supreme"
  ) {
    return QAI2_DEEP_MODEL;
  }
  return QAI2_HOUSE_MODEL;
}

/**
 * Chat against QAI2 service (house or deep).
 * Tries /api/chat then /v1/chat/completions.
 */
export async function qai2Chat(messages, { model, timeoutMs = 45000 } = {}) {
  const useModel = model || QAI2_HOUSE_MODEL;
  const attempts = [
    {
      url: `${QAI2_BASE}/api/chat`,
      body: { model: useModel, stream: false, messages },
    },
    {
      url: `${QAI2_BASE}/v1/chat/completions`,
      body: { model: useModel, stream: false, messages },
    },
  ];
  const errors = [];
  for (const a of attempts) {
    try {
      const res = await fetch(a.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(a.body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        errors.push(`${res.status}`);
        continue;
      }
      const text =
        data.message?.content ||
        data.choices?.[0]?.message?.content ||
        data.reply ||
        data.response ||
        "";
      if (String(text).trim()) {
        return {
          ok: true,
          text: String(text).trim(),
          model: useModel,
          engine: useModel.includes("qtransform") || useModel !== QAI2_HOUSE_MODEL
            ? "qai2-deep"
            : "qai2-house",
        };
      }
      errors.push("empty");
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  throw new Error(`QAI2 (${useModel}) failed: ${errors.join("; ")}`);
}

export function modelCatalog() {
  return {
    house: QAI2_HOUSE_MODEL,
    deep: QAI2_DEEP_MODEL,
    base: QAI2_BASE,
    note: "Deep Assist prefers QAI2_DEEP_MODEL (qai2-qtransform or Cyril-QAI when hosted). Set QAI2_DEEP_MODEL env to override.",
  };
}
