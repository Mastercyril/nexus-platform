/**
 * QLink Multi-Model & Multi-Role Interconnector for Q / QAI2 / Q-Genesis.
 * Discovers installed models on the QAI2 host (so it never stalls on missing
 * models), runs parallel specialist lanes, synthesizes through QAI2, and runs
 * the anti-hallucination audit before returning.
 */
import { qgenesisRoute, qgenesisPreamble, auditReply } from "./qgenesis-skills.mjs";
import { escort, grade } from "./evolution.mjs";
import { checkClaims } from "./claim-check.mjs";
import { recallGraphFor, memoryPreamble, learnFrom } from "./recall.mjs";

const QAI2_BASE = (process.env.QAI2_BASE || process.env.QAI2_API_URL || "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run").replace(/\/$/, "");
const PRIMARY_MODEL = process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";
const TAGS_TTL_MS = 5 * 60 * 1000;
let tagsCache = { ts: 0, models: [] };
let consecutiveFailures = 0;
let breakerOpenUntil = 0;

export async function installedModels(fetchImpl = fetch) {
  const now = Date.now();
  if (tagsCache.models.length && now - tagsCache.ts < TAGS_TTL_MS) return tagsCache.models;
  try {
    const res = await fetchImpl(`${QAI2_BASE}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    const names = Array.isArray(data.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
    if (names.length) {
      tagsCache = { ts: now, models: names };
      return names;
    }
    return [];
  } catch {
    return [];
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
  const {code,secret} = options.identity || {};
  const graph = code && secret ? await recallGraphFor(code,secret,prompt,options.store) : {};
  const plan = escort(prompt,graph.policy);
  const baseSys = "You are Q / QAI2 in QLink interconnected mode (13th Chamber LLC). " +
    plan.hint + qgenesisPreamble(route);
  const privateContext = memoryPreamble(graph.facts,graph.linkedThreads,graph);
  const limit = Math.min(23000,options.timeoutMs || 23000);

  let lanes;
  if (Array.isArray(options.models) && options.models.length) {
    lanes = [PRIMARY_MODEL, ...options.models.filter(m => typeof m === "string" &&
      /^josephdougherty483\/qai2-qtransform(:latest)?$/i.test(m))].slice(0,2);
  } else {
    const available = await installedModels(fetchImpl);
    const specialist = available.find(m => /^josephdougherty483\/qai2-qtransform(:latest)?$/i.test(m));
    lanes = [PRIMARY_MODEL, specialist || PRIMARY_MODEL];
  }

  const roles = [
    "Role: Primary Architect & Q-Genesis Builder (direct, grounded, actionable).",
    "Role: Critic & Evidence Verifier (check formulas, flag unverified claims, tighten accuracy).",
    "Role: Systems Integrator (connect code, memory, and deployment steps).",
  ];

  const results = await Promise.all(
    lanes.map((m, i) => askOllamaModel(m, prompt, baseSys+"\n"+roles[i]+(i===0 ? privateContext : ""), limit, fetchImpl)),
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

  const candidates = [];
  function consider(source,text) {
    const audit = auditReply(text);
    const score = grade(prompt,text,audit.ok && !checkClaims(text,{prompt}).flags.some(f => f.severity === "high"));
    candidates.push({source,text,audit,score});
  }
  results.forEach((r,i) => { if (r.ok) consider(i===0 ? "architect" : "critic",r.text); });
  const clean = candidates.filter(c => c.score.eligible);
  let synthesisFailed = false;
  if (clean.length > 1 && options.synthesize !== false) {
    const synthPrompt =
      `Original user request:\n${prompt}\n\n` +
      clean.map(c => c.source+":\n"+c.text.slice(0,2500)).join("\n\n") +
      "\n\nSynthesize one unified, concise, verified answer in Q's voice. Keep accurate facts, resolve conflicts, and drop any unsupported claims.";
    const merged = await askOllamaModel(
      PRIMARY_MODEL,
      synthPrompt,
      `${baseSys}\nYou are the QLink final synthesizer.`,
      limit,
      fetchImpl,
    );
    if (merged.ok && merged.text) consider("synthesis",merged.text);
    else synthesisFailed = true;
  }

  if (!options.fetchImpl) consecutiveFailures = 0;
  const eligible = candidates.filter(c => c.score.eligible);
  const best = eligible.sort((a,b) => b.score.gel-a.score.gel ||
    Number(b.source==="synthesis")-Number(a.source==="synthesis"))[0];
  const degraded = good.length < lanes.length || synthesisFailed || eligible.length !== candidates.length;
  const audit = best?.audit || candidates[0].audit;
  const saved = code && secret && results[0].ok ? await learnFrom(code,secret,prompt,{
    engine:"qlink", model:PRIMARY_MODEL, qgenesis:route, strategy:plan.strategy,
    score:best?.score || candidates[0].score, recalledIds:graph.ids,
  },options.store) : {saved:false};
  return {
    ok: !!best,
    strategy:plan.strategy, selected:best?.source || null, memory:saved.saved,
    ranking:candidates.map(({source,score}) => ({source,...score})),
    degraded,
    interconnected: [...new Set(good.map((g) => g.model))],
    rolesAnswered:good.length,
    qgenesis: { entity: route.entity, job: route.job, skills: route.skills, phaseMean: route.phaseMean },
    text: best?.text || "No candidate passed the hardware evidence check.",
    audit,
  };
}
