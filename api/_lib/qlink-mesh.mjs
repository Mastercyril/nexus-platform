/**
 * QLink Multi-Model & Multi-Role Interconnector for Q / QAI2 / Q-Genesis.
 * Discovers installed models on the QAI2 host (so it never stalls on missing
 * models), runs parallel specialist lanes, synthesizes through QAI2, and runs
 * the anti-hallucination audit before returning.
 */
import { qgenesisRoute, qgenesisPreamble, auditReply } from "./qgenesis-skills.mjs";

const QAI2_BASE = (process.env.QAI2_BASE || process.env.QAI2_API_URL || "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run").replace(/\/$/, "");
const PRIMARY_MODEL = process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2:latest";
const TAGS_TTL_MS = 5 * 60 * 1000;
let tagsCache = { ts: 0, models: [] };
let consecutiveFailures = 0;
let breakerOpenUntil = 0;

async function installedModels(fetchImpl = fetch) {
  const now = Date.now();
  if (tagsCache.models.length && now - tagsCache.ts < TAGS_TTL_MS) return tagsCache.models;
  try {
    const res = await fetchImpl(`${QAI2_BASE}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [PRIMARY_MODEL];
    const data = await res.json().catch(() => ({}));
    const names = Array.isArray(data.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
    if (names.length) {
      tagsCache = { ts: now, models: names };
      return names;
    }
    return [PRIMARY_MODEL];
  } catch {
    return [PRIMARY_MODEL];
  }
}

async function askOllamaModel(model, prompt, system, timeoutMs = 30000, fetchImpl = fetch) {
  const messages = [
    { role: "system", content: system },
    { role: "user", content: String(prompt || "").slice(0, 16000) },
  ];
  try {
    const res = await fetchImpl(`${QAI2_BASE}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: false, messages }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      const text = data.message?.content || data.choices?.[0]?.message?.content || data.reply || "";
      if (String(text).trim()) return { ok: true, model, text: String(text).trim() };
    }
  } catch {
    /* fall through */
  }
  return { ok: false, model, text: "" };
}

/**
 * Interconnect models (or parallel Q-Genesis specialist roles when 1 model is installed)
 * through QLink, synthesize through QAI2, and run anti-hallucination audit.
 */
export async function qlinkInterconnect(prompt, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const now = Date.now();
  if (!options.fetchImpl && now < breakerOpenUntil) {
    const route = qgenesisRoute(prompt);
    return {
      ok: false,
      degraded: true,
      circuitOpen: true,
      interconnected: [],
      qgenesis: { entity: route.entity, job: route.job, skills: route.skills, phaseMean: route.phaseMean },
      text: "",
      audit: { ok: true, flags: [], evidenceTier: "classical_simulation" },
    };
  }
  const route = qgenesisRoute(prompt);
  const baseSys = "You are Q / QAI2 in QLink interconnected mode (13th Chamber LLC)." + qgenesisPreamble(route);

  let lanes;
  if (Array.isArray(options.models) && options.models.length) {
    lanes = options.models.slice(0, 3);
  } else {
    const available = await installedModels(fetchImpl);
    lanes = available.length >= 2 ? available.slice(0, 2) : [available[0], available[0]];
  }

  const roles = [
    "Role: Primary Architect & Q-Genesis Builder (direct, grounded, actionable).",
    "Role: Critic & Evidence Verifier (check formulas, flag unverified claims, tighten accuracy).",
    "Role: Systems Integrator (connect code, memory, and deployment steps).",
  ];

  const results = await Promise.all(
    lanes.map((m, i) => askOllamaModel(m, prompt, `${baseSys}\n${roles[i] || roles[0]}`, options.timeoutMs || 35000, fetchImpl)),
  );
  const good = results.filter((r) => r.ok && r.text);
  if (!good.length) {
    if (!options.fetchImpl) {
      consecutiveFailures += 1;
      if (consecutiveFailures >= 3) breakerOpenUntil = Date.now() + 60000;
    }
    return {
      ok: false,
      degraded: true,
      interconnected: [],
      qgenesis: { entity: route.entity, job: route.job, skills: route.skills, phaseMean: route.phaseMean },
      text: "",
      audit: { ok: true, flags: [] },
    };
  }

  let finalText = good[0].text;
  if (good.length > 1 && options.synthesize !== false) {
    const synthPrompt =
      `Original user request:\n${prompt}\n\n` +
      good.map((g, i) => `Lane ${i + 1} (${g.model}):\n${g.text.slice(0, 2500)}`).join("\n\n") +
      "\n\nSynthesize one unified, concise, verified answer in Q's voice. Keep accurate facts, resolve conflicts, and drop any unsupported claims.";
    const merged = await askOllamaModel(
      good[0].model,
      synthPrompt,
      `${baseSys}\nYou are the QLink final synthesizer.`,
      options.timeoutMs || 35000,
      fetchImpl,
    );
    if (merged.ok && merged.text) finalText = merged.text;
  }

  if (!options.fetchImpl) consecutiveFailures = 0;
  const degraded = good.length < lanes.length;
  const audit = auditReply(finalText, {
    hasToolEvidence: Boolean(options.hasToolEvidence),
    verifiedJobIds: options.verifiedJobIds,
  });
  return {
    ok: true,
    degraded,
    interconnected: good.map((g) => g.model),
    qgenesis: { entity: route.entity, job: route.job, skills: route.skills, phaseMean: route.phaseMean },
    text: finalText,
    audit,
  };
}
