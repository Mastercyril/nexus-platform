/**
 * Vercel Serverless Function: /api/chat
 * QAI2 gets about 20s, then Gemini races it. The handler stays under 55s.
 * Gemini walks an ordered model list and skips retired or busy models.
 */

import {
  geminiKeyFromEnv,
  geminiStatusRetries,
  orderedGeminiModels,
  readableUpstreamError,
  textGenerationConfig,
  userEndedContents,
} from "../lib/gemini-models.js";
import { recallGraphFor, memoryPreamble, learnFrom } from "./_lib/recall.mjs";
import { chooseRoute } from "./_lib/negentropy-router.mjs";
import { qgenesisRoute, qgenesisPreamble, auditReply } from "./_lib/qgenesis-skills.mjs";
import { searchKnowledge, knowledgePreamble } from "./_lib/knowledge.mjs";
import { noteGap } from "./_lib/gaps.mjs";
import { extractMultimodal, geminiContents, gatewayMessages } from "./_lib/multimodal.mjs";
import { recallForPrompt, recallMeta, refreshEvolutionCardsFromDisk } from "./_lib/evolution-recall.mjs";
import { recallCodexForPrompt, codexRecallMeta, scheduleCodexSync } from "./_lib/codex-recall.mjs";
import { encodePromptContext } from "./_lib/bit-encode.mjs";
import { qlangTool } from "./_lib/qlang/index.mjs";
import * as selfEdit from "./_lib/self-edit.mjs";
import { checkClaims } from "./_lib/claim-check.mjs";
import { getBreaker } from "./_lib/circuit-breaker.mjs";
import { isCasualChatPrompt, REPLY_STYLE_RULE, SAFETY_INVARIANT_RULE } from "./_lib/reply-style.mjs";

const CHAT_VERSION = "21.3.0";

const DEFAULT_OLLAMA_MODEL = process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";
const DEEP_OLLAMA_MODEL = process.env.QAI2_DEEP_MODEL || process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";
const RACE_MS = 52000;
const HEAD_MS = 20000;
const QAI2_DEFAULT = "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run";

export const config = { maxDuration: 60 };

// Runtime upgrade: per-engine circuit breakers (generic labels only).
const primaryBreaker = getBreaker("primary");
const backupBreaker = getBreaker("backup");
const diskRefresh = refreshEvolutionCardsFromDisk().catch(() => null);

function safeRecall(prompt) {
  try {
    return recallForPrompt(prompt);
  } catch {
    return { triggered: false, cards: [], block: "", threshold: 0 };
  }
}

function safeCodexRecall(prompt) {
  try {
    return recallCodexForPrompt(prompt);
  } catch {
    return { triggered: false, cards: [], block: "", threshold: 0 };
  }
}

function liveSystemPrompt() {
  try {
    return selfEdit.currentPrompt("prompts/api-chat", SYSTEM_PROMPT);
  } catch {
    return SYSTEM_PROMPT;
  }
}

function safeEncode(prompt) {
  try {
    return encodePromptContext(prompt);
  } catch {
    return { triggered: false, block: "", reply: "", packet: null, exclusive: false };
  }
}

function safeClaimCheck(reply, ctx) {
  try {
    return checkClaims(reply, ctx);
  } catch {
    return { checked: false, confidence: "unknown", flags: [], note: "Claim check unavailable." };
  }
}

/** Attach runtime metadata to a successful text reply (existing fields unchanged). */
function withRuntimeMeta(out, recall, body) {
  const scores = (recall.cards || []).map((c) => Math.max(0, Number(c.score) || 0));
  const route = chooseRoute(scores.length ? scores : [1], {
    hasMedia: false,
    primaryAvailable: out.engine !== "gemini-fallback",
  });
  return {
    ...out,
    evolution_recall: recallMeta(recall),
    codex_recall: codexRecallMeta(recall.codex || recall),
    memory_route: recall.memory_route || routeMemorySafe(recall),
    routing: {
      target: route.target,
      negentropy: route.negentropy,
      reason: route.reason,
    },
    claim_check: safeClaimCheck(out.reply || out.text || "", {
      prompt: body.__prompt,
      mode: body?.mode || body?.lane || "",
      deep: Boolean(body?.deep),
      engine: out.engine,
      injectedCards: recall.cards,
    }),
  };
}

function routeMemorySafe(recall) {
  try {
    return recall?.memory_route || { decision: "no-memory", negentropy: 0, uncertain: false };
  } catch {
    return { decision: "no-memory", negentropy: 0, uncertain: false };
  }
}

const ABOUT_US = /\b(qsam|qbtc|qchain|qai2|nexus|q-?link|q-?token|qelts?|qels|score|escort|q-?sink|13th chamber|quantum[- ]proof|airdrop|wallet|genesis|oracle|codex|astra)\b/i;

function pickChatModel(body) {
  const mode = String(body?.mode || body?.lane || "").toLowerCase();
  if (body?.deep || ["deep", "research", "math", "code", "supreme", "argon", "fable"].includes(mode)) {
    return DEEP_OLLAMA_MODEL;
  }
  return DEFAULT_OLLAMA_MODEL;
}

const SYSTEM_PROMPT =
  "You are Q — QAI2 XO Alpha Standalone v21 for Quantum Nexus (13th Chamber LLC). " +
  "Be technically precise, concise, and grounded. " +
  REPLY_STYLE_RULE +
  " " +
  SAFETY_INVARIANT_RULE;

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Nexus-Code,X-Nexus-Secret");
}

function requestOp(req) {
  const fromQuery = req.query?.op;
  if (typeof fromQuery === "string" && fromQuery) return fromQuery;
  try {
    return new URL(req.url || "/", "http://localhost").searchParams.get("op") || "";
  } catch {
    return "";
  }
}

function linkSignals(signals) {
  const child = new AbortController();
  const stop = () => child.abort();
  for (const signal of signals) {
    if (signal.aborted) child.abort();
    else signal.addEventListener("abort", stop, { once: true });
  }
  return child;
}

function firstSuccess(racers) {
  return new Promise((resolve, reject) => {
    let left = racers.length;
    const errors = [];
    if (!left) {
      reject(new Error("No attempts"));
      return;
    }
    for (const racer of racers) {
      Promise.resolve(racer).then(resolve, (err) => {
        errors.push(err instanceof Error ? err.message : String(err));
        left -= 1;
        if (left === 0) reject(new Error(errors.filter(Boolean).slice(-2).join("; ") || "did not answer"));
      });
    }
  });
}

function extractQai2Reply(data) {
  const reply = data?.reply || data?.message?.content || data?.choices?.[0]?.message?.content;
  return typeof reply === "string" ? reply.trim() : "";
}

async function callPrimary(prompt, history, model, signal, sysExtra = "") {
  const bases = [];
  const api = (process.env.QAI2_API_URL || process.env.QAI2_BASE || "").replace(/\/$/, "");
  const ollama = (process.env.OLLAMA_HOST || "").replace(/\/$/, "");
  if (api) bases.push(api);
  if (ollama && ollama !== api) bases.push(ollama);
  if (!bases.length) bases.push(QAI2_DEFAULT);

  const messages = [
    { role: "system", content: (await liveSystemPrompt()) + sysExtra },
    ...(Array.isArray(history) ? history : []),
    { role: "user", content: prompt },
  ];
  const headers = { "Content-Type": "application/json" };
  if (process.env.NEXUS_API_KEY) headers.Authorization = `Bearer ${process.env.NEXUS_API_KEY}`;

  const attempts = [];
  for (const base of bases) {
    attempts.push(
      { url: `${base}/api/chat`, body: { model, messages, stream: false } },
      { url: `${base}/v1/chat/completions`, body: { model, messages, stream: false } },
      { url: `${base}/api/chat`, body: { prompt, history, backend: "qai2" } },
    );
  }
  const controllers = attempts.map(() => new AbortController());
  const stop = () => controllers.forEach((c) => c.abort());
  if (signal) {
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  }
  try {
    return await firstSuccess(
      attempts.map(async (attempt, index) => {
        const resp = await fetch(attempt.url, {
          method: "POST",
          headers,
          body: JSON.stringify(attempt.body),
          signal: controllers[index].signal,
        });
        const raw = await resp.text();
        let data = {};
        try {
          data = raw ? JSON.parse(raw) : {};
        } catch {
          data = {};
        }
        if (!resp.ok) throw new Error(resp.status === 404 ? "QAI2 path is not on that host" : readableUpstreamError(resp.status, "QAI2"));
        const reply = extractQai2Reply(data);
        if (!reply) throw new Error("QAI2 returned an empty reply");
        controllers.forEach((c, j) => {
          if (j !== index) c.abort();
        });
        return {
          reply,
          engine: "qai2-v21",
          model,
          fallback_used: false,
          version: CHAT_VERSION,
        };
      }),
    );
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

async function callGeminiFallback(prompt, history, signal, sysExtra = "") {
  const apiKey = geminiKeyFromEnv(process.env);
  const gateway = process.env.AI_GATEWAY_API_KEY || process.env.CHAMBER_TOKEN || "";
  if (!apiKey && !gateway) throw new Error("GEMINI_API_KEY not set");
  const models = orderedGeminiModels(process.env.GEMINI_MODEL);
  const contents = [];
  for (const m of Array.isArray(history) ? history : []) {
    if (!m?.content) continue;
    contents.push({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: String(m.content) }],
    });
  }
  contents.push({ role: "user", parts: [{ text: prompt }] });
  const safeContents = userEndedContents(contents);
  let last = "Gemini did not answer";
  for (const model of models) {
    if (signal?.aborted) break;
    const local = AbortSignal.timeout(12000);
    const child = linkSignals([...(signal ? [signal] : []), local]);
    if (gateway) {
      try {
        const resp = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${gateway}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: model.startsWith("google/") ? model : `google/${model}`,
            messages: [
              { role: "system", content: (await liveSystemPrompt()) + sysExtra },
              ...(Array.isArray(history) ? history : []),
              { role: "user", content: prompt },
            ],
          }),
          signal: child.signal,
        });
        const data = await resp.json().catch(() => ({}));
        const reply = data?.choices?.[0]?.message?.content?.trim() || "";
        if (resp.ok && reply) {
          return { reply, engine: "gemini-fallback", model: `google/${model}`, fallback_used: true, version: "21.3.0" };
        }
        if (!geminiStatusRetries(resp.status) && resp.status !== 401 && resp.ok) last = "Empty Gemini reply";
      } catch (err) {
        if (signal?.aborted) throw err;
      }
    }
    if (!apiKey) continue;
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: (await liveSystemPrompt()) + sysExtra }] },
            contents: safeContents,
            generationConfig: textGenerationConfig(800),
          }),
          signal: child.signal,
        },
      );
      const data = await resp.json().catch(() => ({}));
      if (resp.status === 401 || resp.status === 402 || resp.status === 403) {
        throw new Error(readableUpstreamError(resp.status, "Gemini backup"));
      }
      if (geminiStatusRetries(resp.status)) {
        last = readableUpstreamError(resp.status, "Gemini backup");
        continue;
      }
      if (!resp.ok) {
        last = readableUpstreamError(resp.status, "Gemini backup");
        continue;
      }
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const reply = parts.map((p) => p.text || "").join("").trim();
      if (!reply) {
        last = "Gemini returned an empty reply";
        continue;
      }
      return { reply, engine: "gemini-fallback", model, fallback_used: true, version: "21.3.0" };
    } catch (err) {
      if (signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : "Gemini did not answer";
      if (/refused the credentials|no remaining credit|refused the request/.test(msg)) throw err;
      last = msg;
    }
  }
  throw new Error(last);
}

function parseTextParts(content) {
  return content
    .map((p) => (typeof p === "string" ? p : p && typeof p.text === "string" ? p.text : ""))
    .filter(Boolean)
    .join("\n");
}

/**
 * Multimodal turn: images / video / audio / PDF / file attachments are read by the
 * vision-capable backup, walking the same ordered model list as the text fallback.
 * The text-only QAI2 model cannot see attachments, so it is not asked.
 */
async function callMultimodal(prompt, history, media, sysExtra = "") {
  const apiKey = geminiKeyFromEnv(process.env);
  const gateway = process.env.AI_GATEWAY_API_KEY || process.env.CHAMBER_TOKEN || "";
  if (!apiKey && !gateway) throw new Error("Vision backup is not configured");
  const models = orderedGeminiModels(process.env.GEMINI_MODEL);
  const contents = userEndedContents(geminiContents(prompt, history, media));
  const budget = AbortSignal.timeout(50000);
  let last = "Vision backup did not answer";
  for (const model of models) {
    if (budget.aborted) break;
    const child = linkSignals([budget, AbortSignal.timeout(30000)]);
    if (gateway) {
      try {
        const resp = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: "Bearer " + gateway, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: model.startsWith("google/") ? model : "google/" + model,
            messages: gatewayMessages((await liveSystemPrompt()) + sysExtra, prompt, history, media),
          }),
          signal: child.signal,
        });
        const data = await resp.json().catch(() => ({}));
        const c = data?.choices?.[0]?.message?.content;
        const reply = typeof c === "string" ? c.trim() : "";
        if (resp.ok && reply) {
          return { reply, engine: "gemini-multimodal", model: "google/" + model, fallback_used: false, multimodal: true, version: "21.3.0" };
        }
      } catch {
        if (budget.aborted) break;
      }
    }
    if (!apiKey) continue;
    try {
      const resp = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + encodeURIComponent(apiKey),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: (await liveSystemPrompt()) + sysExtra }] },
            contents,
            generationConfig: textGenerationConfig(2400),
          }),
          signal: child.signal,
        },
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        last = readableUpstreamError(resp.status, "Vision backup");
        if (resp.status === 401 || resp.status === 402) break;
        continue;
      }
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const reply = parts.map((p) => p.text || "").join("").trim();
      if (!reply) {
        last = "Vision backup returned an empty reply";
        continue;
      }
      return { reply, engine: "gemini-multimodal", model, fallback_used: false, multimodal: true, version: "21.3.0" };
    } catch (err) {
      if (budget.aborted) break;
      last = err instanceof Error && err.name === "TimeoutError" ? "Vision backup timed out" : "Vision backup did not answer";
    }
  }
  throw new Error(last);
}

async function handleQLink(req, res) {
  if (req.method !== "POST") return res.status(401).json({ ok: false });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const code = String(req.headers["x-nexus-code"] || "");
  const secret = String(req.headers["x-nexus-secret"] || "");
  try {
    const { consultQLink } = await import("./_lib/qlink/bridge.server.mjs");
    const result = await consultQLink({
      draft: String(body.draft || ""),
      userText: String(body.userText || ""),
      identity: { code, secret },
    });
    return res.status(200).json({
      ok: true,
      skipped: Boolean(result.skipped),
      consulted: result.consulted,
      text: result.text,
      label: result.label || "",
    });
  } catch {
    return res.status(200).json({ ok: true, skipped: true, consulted: false, text: String(body.draft || "") });
  }
}

async function handleTts(req, res) {
  if (req.method !== "POST") return res.status(401).json({ ok: false });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const code = String(req.headers["x-nexus-code"] || "");
  const secret = String(req.headers["x-nexus-secret"] || "");
  try {
    const { synthesizeQVoice } = await import("./_lib/qlink/tts.server.mjs");
    const result = await synthesizeQVoice({ text: String(body.text || ""), code, secret });
    if ("skipped" in result) return res.status(200).json({ ok: true, skipped: true });
    return res.status(200).json({ ok: true, skipped: false, audioBase64: result.audioBase64, mime: result.mime });
  } catch {
    return res.status(200).json({ ok: true, skipped: true });
  }
}

async function handleJoseph(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "www.13thquantumchamber.com");
  try {
    const { josephVoice } = await import("./_lib/joseph-voice.mjs");
    const wav = await josephVoice(String(body.text || ""), `https://${host}`);
    res.setHeader("Content-Type", "audio/wav");
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(wav);
  } catch {
    return res.status(503).json({ ok: false, skipped: true });
  }
}

async function handleQLinkMesh(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const prompt = String(body.prompt || body.message || "").trim();
  if (!prompt) return res.status(400).json({ ok: false, error: "prompt required" });
  try {
    const { qlinkInterconnect } = await import("./_lib/qlink-mesh.mjs");
    const out = await qlinkInterconnect(prompt, {
      models: Array.isArray(body.models) ? body.models : undefined,
      synthesize: body.synthesize !== false,
    });
    return res.status(out.ok ? 200 : 503).json(out);
  } catch {
    return res.status(503).json({ ok: false, error: "qlink mesh unavailable" });
  }
}

async function handleQLang(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST required" });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  try {
    const out = qlangTool({ source: body.source || body.code || "", action: body.action || "eval" });
    return res.status(out.ok ? 200 : 400).json(out);
  } catch (e) {
    return res.status(400).json({ ok: false, error: e instanceof Error ? e.message : "QLang failed" });
  }
}

async function handleSelfEdit(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST required" });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const op = String(body.op || "validate");
  try {
    if (op === "stats") return res.status(200).json({ ok: true, ...selfEdit.selfEditStats() });
    if (op === "log") return res.status(200).json({ ok: true, audit: selfEdit.auditLog() });
    if (op === "rollback") return res.status(200).json(selfEdit.rollbackPatch());
    if (op === "propose") return res.status(200).json(selfEdit.proposePatch(body));
    if (op === "apply") {
      const out = selfEdit.applyPatch(body);
      return res.status(out.ok ? 200 : 400).json(out);
    }
    return res.status(200).json(selfEdit.validatePatch(body));
  } catch (e) {
    return res.status(400).json({ ok: false, error: e instanceof Error ? e.message : "self-edit failed" });
  }
}

async function handleCodexMemory(req, res) {
  try {
    const { codexRecallStats, recallCodexForPrompt, refreshCodexFromWordPress } = await import("./_lib/codex-recall.mjs");
    if (req.method === "GET") return res.status(200).json({ ok: true, ...codexRecallStats() });
    if (req.method !== "POST") return res.status(405).json({ ok: false, error: "GET or POST required" });
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (body.op === "sync") {
      const sync = await refreshCodexFromWordPress({ force: true });
      return res.status(200).json({ ok: true, sync: { ok: sync.ok, source: sync.source, cards: sync.cards, quarantined: sync.quarantined }, stats: codexRecallStats() });
    }
    const recall = recallCodexForPrompt(String(body.prompt || body.query || ""));
    return res.status(200).json({
      ok: true,
      recall: { triggered: recall.triggered, cards: recall.cards.map((c) => ({ id: c.id, title: c.title, claim_ceiling: c.claim_ceiling, score: c.score })) },
      stats: codexRecallStats(),
    });
  } catch (e) {
    return res.status(400).json({ ok: false, error: e instanceof Error ? e.message : "codex memory failed" });
  }
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  const op = requestOp(req);
  if (op === "qlink") return handleQLink(req, res);
  if (op === "tts") return handleTts(req, res);
  if (op === "joseph") return handleJoseph(req, res);
  if (op === "qlink-mesh") return handleQLinkMesh(req, res);
  if (op === "qlang") return handleQLang(req, res);
  if (op === "self-edit") return handleSelfEdit(req, res);
  if (op === "codex-memory") return handleCodexMemory(req, res);
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  let body;
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  } catch {
    return res.status(400).json({ error: "Request body must be valid JSON" });
  }
  if (!body || typeof body !== "object") body = {};
  const messages = Array.isArray(body.messages) ? body.messages : [];
  let prompt = String(body.prompt || body.message || "").trim();
  const history = [];

  // Attachments (images, video, audio, PDF, text files) take the multimodal path.
  let mm = null;
  try {
    mm = extractMultimodal(body);
  } catch {
    mm = null;
  }
  if (mm?.multimodal) {
    if (mm.error) return res.status(400).json({ error: mm.error, multimodal: true });
    const mmPrompt = mm.prompt || "";
    const mmCode = String(req.headers["x-nexus-code"] || "");
    const mmSecret = String(req.headers["x-nexus-secret"] || "");
    const mmIdentity = Boolean(mmCode && mmSecret);
    const route = qgenesisRoute(mmPrompt || "attachment");
    const qgMeta = { entity: route.entity, job: route.job, skills: route.skills, phaseMean: route.phaseMean };
    let knowledge = "";
    try {
      knowledge = mmPrompt ? knowledgePreamble(searchKnowledge(mmPrompt)) : "";
    } catch {
      knowledge = "";
    }
    let visitor = "";
    if (mmIdentity && mmPrompt) {
      try {
        const graph = await recallGraphFor(mmCode, mmSecret, mmPrompt);
        visitor = memoryPreamble(graph.facts, graph.linkedThreads, {
          uncertain: graph.uncertain,
          negentropy: graph.negentropy,
        });
      } catch {
        visitor = "";
      }
    }
    const errors = [];
    try {
      const out = await callMultimodal(mmPrompt, mm.history, mm.media, qgenesisPreamble(route) + knowledge + visitor);
      const audit = auditReply(out.reply || "");
      if (mmIdentity && mmPrompt) {
        try {
          await learnFrom(mmCode, mmSecret, mmPrompt, { ...out, qgenesis: qgMeta });
        } catch {
          /* memory is best effort */
        }
      }
      const mediaRoute = chooseRoute([1], { hasMedia: true });
      return res.status(200).json({
        ...out,
        attachments_read: mm.media.length + mm.history.reduce((n, h) => n + h.media.length, 0),
        ...(mm.skipped.length ? { attachments_skipped: mm.skipped } : {}),
        qgenesis: qgMeta,
        audit,
        errors,
        memory: mmIdentity,
        memory_route: mediaRoute,
      });
    } catch (err) {
      errors.push("multimodal: " + (err instanceof Error ? err.message : "request failed"));
      return res.status(503).json({
        error: "The attachment could not be read right now. Files were not analyzed; please retry.",
        version: "21.3.0",
        multimodal: true,
        errors,
      });
    }
  }

  for (const m of messages) {
    const content = typeof m?.content === "string" ? m.content : Array.isArray(m?.content) ? parseTextParts(m.content) : "";
    if (m?.role === "user" && content) prompt = content.trim();
    if ((m?.role === "user" || m?.role === "assistant") && content) {
      history.push({ role: m.role, content: content.trim() });
    }
  }
  if (history.length && history[history.length - 1].role === "user" && history[history.length - 1].content === prompt) {
    history.pop();
  }
  if (!prompt) return res.status(400).json({ error: "prompt or messages required" });

  const encoded = safeEncode(prompt);
  if (encoded.exclusive && encoded.packet?.roundtrip_ok) {
    return res.status(200).json({
      reply: encoded.reply,
      engine: "local-encode",
      model: "qlink-encode",
      fallback_used: false,
      version: CHAT_VERSION,
      encoding: encoded.packet,
    });
  }

  const model = pickChatModel(body);
  const nxCode = String(req.headers["x-nexus-code"] || "");
  const nxSecret = String(req.headers["x-nexus-secret"] || "");
  const hasIdentity = Boolean(nxCode && nxSecret);
  // Two separate sources, kept apart: shared published knowledge (same for everyone, read-only)
  // and this visitor's own private memory (only with a valid code and secret).
  let knowledge = "";
  try {
    const hits = searchKnowledge(prompt);
    knowledge = knowledgePreamble(hits);
    // A question about 13th Chamber that the published pages could not answer is a learning gap.
    // Only a scrubbed, anonymous question is kept (no code, no identity, nothing personal).
    if (!hits.length && ABOUT_US.test(prompt)) void noteGap(prompt);
  } catch {
    knowledge = "";
  }
  const route = qgenesisRoute(prompt);
  const qgMeta = { entity: route.entity, job: route.job, skills: route.skills, phaseMean: route.phaseMean };
  const graph = hasIdentity ? await recallGraphFor(nxCode, nxSecret, prompt) : { facts: [], linkedThreads: [], uncertain: false, negentropy: 0 };
  const visitor = hasIdentity ? memoryPreamble(graph.facts, graph.linkedThreads, {
    uncertain: graph.uncertain,
    negentropy: graph.negentropy,
  }) : "";
  const casual = isCasualChatPrompt(prompt);
  const sysExtra = (casual ? "" : qgenesisPreamble(route)) + knowledge + visitor;
  // Topic-triggered selective evolution recall: only strongly relevant cards are added.
  await diskRefresh;
  scheduleCodexSync();
  const recall = casual ? { triggered: false, cards: [], block: "", threshold: 0 } : safeRecall(prompt);
  const codex = casual ? { triggered: false, cards: [], block: "", threshold: 0 } : safeCodexRecall(prompt);
  recall.codex = codex;
  const sysWithRecall = sysExtra + (recall.triggered ? recall.block : "") + (codex.triggered ? codex.block : "") + (encoded.triggered ? encoded.block : "");
  body.__prompt = prompt;

  const budget = linkSignals([AbortSignal.timeout(RACE_MS)]);
  const errors = [];
  // Circuit breaker: an open primary circuit skips immediately instead of waiting on a dead upstream.
  let primarySkipped = false;
  let primary;
  if (!primaryBreaker.allow()) {
    primarySkipped = true;
    errors.push("qai2: skipped while primary circuit is open");
    // Never settles: nothing is requested from the primary, and no rejection can leak.
    primary = new Promise(() => {});
  } else {
    const t0 = Date.now();
    primary = callPrimary(prompt, history, model, budget.signal, sysWithRecall).then(
      (value) => {
        primaryBreaker.recordSuccess(Date.now() - t0);
        return value;
      },
      (err) => {
        // A budget abort after the backup already won is not the primary's fault.
        if (!budget.signal.aborted) primaryBreaker.recordFailure(Date.now() - t0, Date.now() - t0 >= HEAD_MS);
        throw err;
      },
    );
  }
  primary = primary.catch((err) => {
    if (!primarySkipped) errors.push(`qai2: ${err instanceof Error ? err.message : "request failed"}`);
    throw err;
  });

  let primaryFailed = primarySkipped;
  let headTimer;
  const early = primarySkipped
    ? { kind: "fail" }
    : await Promise.race([
        primary.then((value) => ({ kind: "qai", value })).catch(() => {
          primaryFailed = true;
          return { kind: "fail" };
        }),
        new Promise((resolve) => {
          headTimer = setTimeout(() => resolve({ kind: "head" }), HEAD_MS);
        }),
      ]);
  if (headTimer) clearTimeout(headTimer);
  if (early.kind === "head" && !primarySkipped) {
    // Primary still silent after the head window: count it as slow so repeated stalls open the circuit.
    primaryBreaker.recordFailure(HEAD_MS, true);
  }

  try {
    if (early.kind === "qai") {
      budget.abort();
      const audit = auditReply(early.value.reply || early.value.text || "");
      if (hasIdentity) await learnFrom(nxCode, nxSecret, prompt, { ...early.value, qgenesis: qgMeta });
      return res.status(200).json({ ...withRuntimeMeta(early.value, recall, body), qgenesis: qgMeta, audit, errors, memory: hasIdentity });
    }
    const gem = (backupBreaker.allow()
      ? (() => {
          const tb = Date.now();
          return callGeminiFallback(prompt, history, budget.signal, sysWithRecall).then(
            (v) => {
              backupBreaker.recordSuccess(Date.now() - tb);
              return v;
            },
            (err) => {
              if (!budget.signal.aborted) backupBreaker.recordFailure(Date.now() - tb);
              throw err;
            },
          );
        })()
      : Promise.reject(new Error("backup circuit open"))
    ).catch((err) => {
      errors.push(`gemini-fallback: ${err instanceof Error ? err.message : "request failed"}`);
      throw err;
    });
    if (primaryFailed) {
      const out = await gem;
      budget.abort();
      const audit = auditReply(out.reply || out.text || "");
      if (hasIdentity) await learnFrom(nxCode, nxSecret, prompt, { ...out, qgenesis: qgMeta });
      return res.status(200).json({ ...withRuntimeMeta(out, recall, body), qgenesis: qgMeta, audit, errors, memory: hasIdentity });
    }
    const winner = await firstSuccess([primary, gem]);
    budget.abort();
    const audit = auditReply(winner.reply || winner.text || "");
    if (hasIdentity) await learnFrom(nxCode, nxSecret, prompt, { ...winner, qgenesis: qgMeta });
    return res.status(200).json({ ...withRuntimeMeta(winner, recall, body), qgenesis: qgMeta, audit, errors, memory: hasIdentity });
  } catch {
    budget.abort();
    return res.status(503).json({
      error: "QAI2 did not answer, and the Gemini backup could not take over.",
      version: "21.3.0",
      errors: errors.map((item) => String(item).replace(/\b(401|402|403|429|500|502|503|504)\b/g, "").replace(/\s+/g, " ").trim()),
    });
  }
}
