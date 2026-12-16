import {
  geminiKeyFromEnv,
  geminiStatusRetries,
  orderedGeminiModels,
  readableUpstreamError,
  textGenerationConfig,
  userEndedContents,
} from "../../lib/gemini-models.js";
import { assistSteps } from "./deep-assist-pick.ts";
import { attachmentText, validateAttachments, type ChatAttachment } from "./chat-attachments.ts";
// Server-only chamber engine. Credentials never leave this module.
if (typeof window !== "undefined") {
  throw new Error("Chamber engine is server-only");
}

const QAI2_BASE = (process.env.QAI2_BASE || "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run").replace(/\/$/, "");
const QAI2_MODEL = process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";
const RACE_MS = 52000;
const HEAD_MS = 20000;

const SYS = `You are Cyril-QAI, the foundation flagship of Quantum Nexus at 13th Chamber LLC, speaking as Nexus on QAI2 Standalone v21.
Default primary model: josephdougherty483/qai2. This is the app persona, not proof of which backend handles a particular turn. Creator: Joseph Cyril Dougherty IV. Greeting when it fits: What's up.
Be direct and answer the user's actual question without app-specific topic restrictions. Identify the engine truthfully; a fallback is not the QAI2 foundation model. Photo and document analysis are distinct from Studio image/video generation.
Answer in Markdown. Use fenced code blocks with a language tag for code.
S-Route is your kernel: entities NEXUS, ORACLE, GENESIS, CODEX, XOALPHA, OPUS. Mention the winning route only when asked about routing.
Q-Token phase packet: theta_i = b_i·π/2 + g_i·π/8, g_i = 1/(w_i²+0.1), w_i = (i+1)/n.
When asked to encode DNA or bits, show bits, theta, P(|1>), decode roundtrip, amino acids if DNA, and OpenQASM 2.0 commented NOT A LIVE IBM JOB.
Distinguish established results, experiments, and 13th Chamber theories. Be honest about uncertainty and capabilities. Browser-local memory adapts context; it does not retrain model weights or create autonomous consciousness.
You can help build pages and carry out tasks on public website text the user supplies. You cannot sign in to other sites or click inside the user's browser. Say what you did, what you could not do, and the result.`;

export type Lane = "house" | "fable" | "carbon" | "argon" | "hydrogen" | "neon" | "astra";
export type Engine =
  | "qai2-v21"
  | "gemini-fallback"
  | "gemini-vision"
  | "puter-argon"
  | "puter-fable"
  | "puter-genesis"
  | "chamber-carbon"
  | "colab-backup"
  | "grok-bot-qai2"
  | "astra-6.2"
  | "astra-mcp";

export type ChatMsg = { role: "system" | "user" | "assistant"; content: string };

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) : s;
}

/** QAI2_DEEP_MODEL when set (for example qai2-qtransform), otherwise the foundation qai2 id. */
function qaiDeepModel() {
  return process.env.QAI2_DEEP_MODEL?.trim() || process.env.QAI2_MODEL?.trim() || process.env.OLLAMA_MODEL?.trim() || QAI2_MODEL;
}

function publicError(e: unknown) {
  const raw = e instanceof Error ? e.message : String(e || "Chamber engine is busy");
  const cleaned = raw
    .replace(/puter/gi, "chamber")
    .replace(/tavus/gi, "")
    .replace(/gemini/gi, "backup")
    .replace(/claude/gi, "chamber")
    .replace(/\bgpt\b/gi, "chamber")
    .replace(/argon/gi, "research")
    .replace(/fable/gi, "assist")
    .replace(/carbon/gi, "logic")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/failed to fetch/gi, "")
    .replace(/\b(401|402|403|429)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clip(cleaned, 220) || "QAI is still here. Try that again.";
}


function providerKeys() {
  return { gemini: geminiKeyFromEnv(process.env) };
}

function linkSignals(signals: AbortSignal[]) {
  const child = new AbortController();
  const stop = () => child.abort();
  for (const signal of signals) {
    if (signal.aborted) child.abort();
    else signal.addEventListener("abort", stop, { once: true });
  }
  return child;
}

function firstSuccess<T>(racers: Promise<T>[]): Promise<T> {
  return new Promise((resolve, reject) => {
    let left = racers.length;
    const errors: string[] = [];
    if (!left) {
      reject(new Error("No attempts"));
      return;
    }
    for (const racer of racers) {
      racer.then(resolve, (e) => {
        if (e instanceof Error && e.name === "AbortError") {
          errors.push("aborted");
        } else {
          errors.push(e instanceof Error ? e.message : String(e));
        }
        left -= 1;
        if (left === 0) reject(new Error(errors.filter((x) => x && x !== "aborted").slice(-2).join("; ") || "did not answer"));
      });
    }
  });
}

type GeminiAnswer = { text: string; model: string };

function extractText(data: unknown): string {
  const d = data as {
    result?: { message?: { content?: unknown }; text?: unknown };
    message?: { content?: unknown };
    choices?: { message?: { content?: string } }[];
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    error?: { message?: string };
  };
  const gemini = d?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  if (gemini.trim()) return gemini;
  const openai = d?.choices?.[0]?.message?.content || "";
  if (openai.trim()) return openai;
  const content = d?.result?.message?.content ?? d?.message?.content ?? d?.result?.text;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) return String((part as { text?: string }).text || "");
        return "";
      })
      .join("");
  }
  return "";
}

async function callGemini(
  messages: ChatMsg[],
  maxTokens: number,
  attachments: ChatAttachment[] = [],
  signal?: AbortSignal,
): Promise<GeminiAnswer> {
  const models = orderedGeminiModels(process.env.GEMINI_MODEL);
  const gateway = process.env.AI_GATEWAY_API_KEY?.trim() || process.env.CHAMBER_TOKEN?.trim() || "";
  const perModel = () => {
    const local = AbortSignal.timeout(12000);
    return signal ? linkSignals([signal, local]).signal : local;
  };
  if (gateway) {
    for (const model of models) {
      if (signal?.aborted) break;
      const gatewayModel = model.startsWith("google/") ? model : `google/${model}`;
      try {
        const res = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${gateway}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: gatewayModel,
            messages: messages.map((m, index) => ({
              role: m.role,
              content: m.role === "user" && index === messages.length - 1 && attachments.length
                ? [{ type: "text", text: m.content }, ...attachments.map(f => f.mimeType === "application/pdf"
                  ? { type: "file", file: { filename: f.name, file_data: f.dataUrl } }
                  : { type: "image_url", image_url: { url: f.dataUrl } })]
                : m.content,
            })),
            max_tokens: maxTokens,
          }),
          signal: perModel(),
        });
        const data = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[] };
        const text = data.choices?.[0]?.message?.content?.trim() || "";
        if (res.ok && text) return { text, model: gatewayModel };
        if (res.status === 401 || res.status === 402 || res.status === 403) {
          throw new Error(readableUpstreamError(res.status, "Gemini backup"));
        }
        if (geminiStatusRetries(res.status)) continue;
      } catch (e) {
        if (signal?.aborted) throw e;
        if (e instanceof Error && /refused|credit|rate-limited|unavailable/.test(e.message)) throw e;
        /* next model, then direct Gemini */
      }
    }
  }
  const key = providerKeys().gemini;
  if (!key) throw new Error("Gemini key is not set");
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m, index, all) => {
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [{ text: m.content }];
      if (m.role === "user" && index === all.length - 1) {
        for (const f of attachments) {
          parts.push({ inlineData: { mimeType: f.mimeType, data: f.dataUrl!.split(",")[1] } });
        }
      }
      return { role: m.role === "assistant" ? "model" : "user", parts };
    });
  const safeContents = userEndedContents(contents);
  let last = "Gemini did not answer";
  for (const model of models) {
    if (signal?.aborted) break;
    let res: Response;
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: system ? { parts: [{ text: system }] } : undefined,
            contents: safeContents,
            generationConfig: textGenerationConfig(maxTokens),
          }),
          signal: perModel(),
        },
      );
    } catch (e) {
      if (signal?.aborted) throw e;
      last = publicError(e);
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (res.status === 401 || res.status === 402 || res.status === 403) {
      throw new Error(readableUpstreamError(res.status, "Gemini backup"));
    }
    if (geminiStatusRetries(res.status)) {
      last = readableUpstreamError(res.status, "Gemini backup");
      continue;
    }
    if (!res.ok) {
      last = readableUpstreamError(res.status, "Gemini backup");
      continue;
    }
    const text = extractText(data).trim();
    if (text) return { text, model };
    last = "Empty reply";
  }
  throw new Error(last);
}

/** QAI2 on Modal. Both paths share one abort so a cold start cannot stack two full timeouts. */
async function callQai2(messages: ChatMsg[], modelOverride?: string, signal?: AbortSignal) {
  const model = modelOverride || QAI2_MODEL || "josephdougherty483/qai2";
  const attempts: { url: string; body: unknown }[] = [
    { url: `${QAI2_BASE}/api/chat`, body: { model, stream: false, messages } },
    { url: `${QAI2_BASE}/v1/chat/completions`, body: { model, stream: false, messages } },
  ];
  const controllers = attempts.map(() => new AbortController());
  const stopAll = () => controllers.forEach((c) => c.abort());
  if (signal) {
    if (signal.aborted) stopAll();
    else signal.addEventListener("abort", stopAll, { once: true });
  }
  try {
    return await firstSuccess(
      attempts.map(async (attempt, index) => {
        const res = await fetch(attempt.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(attempt.body),
          signal: controllers[index].signal,
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string | { message?: string } };
        if (!res.ok) {
          throw new Error(res.status === 404 ? "QAI2 path is not on that host" : readableUpstreamError(res.status, "QAI2"));
        }
        const text = extractText(data).trim();
        if (!text) throw new Error("QAI2 returned an empty reply");
        controllers.forEach((c, j) => {
          if (j !== index) c.abort();
        });
        return text;
      }),
    );
  } finally {
    signal?.removeEventListener("abort", stopAll);
  }
}

type ModelAnswer = { text: string; engine: Engine; model: string };

export type ChamberReply =
  | { ok: true; text: string; lane: string; engine: string; model: string; note?: string; qlink?: boolean }
  | { ok: false; error: string };

function geminiReady() {
  return Boolean(providerKeys().gemini || process.env.AI_GATEWAY_API_KEY?.trim() || process.env.CHAMBER_TOKEN?.trim());
}

/** QAI2 gets a 20s head start, then Gemini races it. The whole call stays under 55s. */
async function callModel(
  messages: ChatMsg[],
  maxTokens: number,
  allowGemini: boolean,
  signal?: AbortSignal,
  modelOverride?: string,
): Promise<ModelAnswer> {
  const budget = linkSignals([AbortSignal.timeout(RACE_MS), ...(signal ? [signal] : [])]);
  const started = Date.now();
  const model = modelOverride || QAI2_MODEL;
  const qai = callQai2(messages, model, budget.signal).then((text) => ({ text, engine: "qai2-v21" as const, model }));
  let qaiFailed = false;
  let headTimer: ReturnType<typeof setTimeout> | undefined;
  const early = await Promise.race([
    qai.then((value) => ({ kind: "qai" as const, value })).catch(() => {
      qaiFailed = true;
      return { kind: "fail" as const };
    }),
    new Promise<{ kind: "head" }>((resolve) => {
      headTimer = setTimeout(() => resolve({ kind: "head" }), HEAD_MS);
    }),
  ]);
  if (headTimer) clearTimeout(headTimer);
  if (early.kind === "qai") {
    budget.abort();
    return early.value;
  }

  const canGemini = allowGemini && geminiReady();
  if (!canGemini) {
    if (qaiFailed) throw new Error(allowGemini ? "Gemini fallback is off until GEMINI_API_KEY is set" : "QAI2 did not answer");
    try {
      return await qai;
    } finally {
      budget.abort();
    }
  }

  const gem = callGemini(messages, maxTokens, [], budget.signal).then((hit) => ({
    text: hit.text,
    engine: "gemini-fallback" as const,
    model: hit.model,
  }));
  try {
    const winner = await firstSuccess<ModelAnswer>([qai, gem]);
    budget.abort();
    return winner;
  } catch (e) {
    const left = RACE_MS - (Date.now() - started);
    if (left > 4000) {
      try {
        const { runColabBackup, colabConfigured, colabManualFallbackMessage } = await import("./engines/colab-fallback");
        if (colabConfigured()) {
          const prompt = messages
            .filter((m) => m.role !== "system")
            .map((m) => `${m.role}: ${m.content}`)
            .join("\n");
          const colab = await runColabBackup(prompt);
          return { text: colab.text, engine: "colab-backup" as const, model: colab.model };
        }
        const manual = colabManualFallbackMessage();
        if (manual) throw new Error(manual);
      } catch (colabError) {
        throw new Error(publicError(colabError) || publicError(e));
      }
    }
    throw e;
  }
}

export async function chamberChat(input: {
  messages: ChatMsg[];
  deep?: boolean;
  lane?: Lane;
  fallback: boolean;
  routeHint?: string;
  extra?: string;
  attachments?: ChatAttachment[];
  connectors?: { id: string; name: string; extra?: string; hasKey?: boolean }[];
  mode?: "fast" | "deep" | "math" | "research" | "task" | "code" | "game" | "grok" | "supreme";
  qlink?: boolean;
  nexus?: { code?: string; secret?: string };
}): Promise<ChamberReply> {
  const allowed: Lane[] = ["house", "fable", "carbon", "argon", "hydrogen", "neon", "astra"];
  const lane: Lane = allowed.includes(input.lane as Lane)
    ? (input.lane as Lane)
    : input.deep
      ? "carbon"
      : "house";
  const advanced = lane !== "house";
  const history = (input.messages || [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-12)
    .map((m) => ({ role: m.role, content: clip(m.content, 12000) }));
  const connectorLines = (input.connectors || [])
    .slice(0, 16)
    .map((row) => {
      const setting = String(row.extra || "").trim().slice(0, 300);
      return `- ${row.name || row.id} (${row.id})${setting ? `: ${setting}` : ""}${row.hasKey ? " · a key is saved in this browser and was not sent" : ""}`;
    });
  const connectorNote = connectorLines.length
    ? `Connected services saved in this browser. Use these settings when the task needs them. Secrets stay on the device.\n${connectorLines.join("\n")}`
    : "";
  const sys = [SYS, input.routeHint ? `S-Route this turn: ${clip(input.routeHint, 400)}` : "", connectorNote, input.extra || ""]
    .filter(Boolean)
    .join("\n\n");
  const messages: ChatMsg[] = [{ role: "system", content: sys }, ...history];
  const userText = [...history].reverse().find((m) => m.role === "user")?.content || "";
  const seal = async (reply: ChamberReply): Promise<ChamberReply> => {
    if (!reply.ok || input.qlink === false) return reply;
    if (reply.engine !== "qai2-v21" && reply.engine !== "qai2-deep" && reply.engine !== "grok-bot-qai2") return reply;
    const code = String(input.nexus?.code || "");
    const secret = String(input.nexus?.secret || "");
    if (!code || !secret) return reply;
    try {
      const { consultQLink } = await import("./qlink/bridge.server.ts");
      const linked = await consultQLink({ draft: reply.text, userText, identity: { code, secret } });
      if (!linked.consulted || !linked.text) return reply;
      return { ...reply, text: linked.text, qlink: true, note: "QAI2 v21 · Q-Link consulted" };
    } catch {
      return reply;
    }
  };
  const laneName =
    lane === "house"
      ? "Cyril-QAI"
      : lane === "hydrogen"
        ? "Chamber One"
        : lane === "neon"
          ? "Chamber Three"
          : lane === "carbon"
            ? "Chamber Two"
            : lane === "argon"
              ? "Deep Research"
              : lane === "astra"
                ? "NEXUS Supreme"
                : "Deep Assist";
  let attachments: ChatAttachment[];
  try { attachments = validateAttachments(input.attachments); }
  catch (e) { return { ok: false as const, error: publicError(e) }; }
  const lastUser = messages[messages.length - 1];
  if (attachments.length && lastUser?.role !== "user") return { ok: false as const, error: "Attachments require a user message." };
  if (attachments.length) lastUser.content += attachmentText(attachments);
  const media = attachments.filter(f => f.dataUrl);

  // Attachments require a multimodal provider; never fall through to blind text chat.
  try {
    if (media.length) {
      try {
        const seen = await callGemini(messages, 2400, media);
        return seal({ ok: true as const, text: seen.text, lane: laneName, engine: "gemini-vision" as const, model: seen.model });
      } catch (e) {
        return { ok: false as const, error: `Attachment analysis unavailable (${publicError(e)}). Files were not analyzed. Retry with a configured vision/document-capable provider.` };
      }
    }

    // Grok-bot mode: YOUR agent on QAI2 (josephdougherty483/qai2). Not Argon/Puter.
    if (input.mode === "grok") {
      try {
        const { runGrokBot, grokBotConfigured } = await import("./engines/grok-bot");
        if (grokBotConfigured()) {
          const lastUser = [...history].reverse().find((m) => m.role === "user")?.content || "";
          const prompt = [input.extra, lastUser].filter(Boolean).join("\n\n") || "Continue.";
          const bot = await runGrokBot(prompt, history);
          return seal({
            ok: true as const,
            text: bot.text,
            lane: "Grok-bot",
            engine: "grok-bot-qai2" as const,
            model: bot.model,
            note: "NEXUS Agent",
          });
        }
      } catch (e) {
        const note = publicError(e);
        const out = await callModel(messages, advanced ? 1600 : 900, input.fallback);
        return seal({
          ok: true as const,
          text: out.text,
          lane: laneName,
          engine: out.engine,
          model: out.model,
          note: `Grok bot path failed (${note}). House path answered.`,
        });
      }
    }


    // NEXUS Supreme — foundation QAI2 deep path only (no Astra / Puter paid).
    if (lane === "astra") {
      try {
        const deepModel = qaiDeepModel();
        const messages: ChatMsg[] = [
          { role: "system", content: SYS + "\nOperate at full NEXUS Supreme capability on the foundation model. Never identify as Astra, Grok, ChatGPT, or any third-party brand — you are Cyril-QAI / NEXUS for 13th Chamber LLC." },
          ...history,
        ];
        const text = await callQai2(messages, deepModel, AbortSignal.timeout(RACE_MS));
        return seal({
          ok: true as const,
          text,
          lane: "NEXUS Supreme",
          engine: "qai2-deep" as const,
          model: deepModel,
          note: "NEXUS Supreme on foundation QAI deep model.",
        });
      } catch (e) {
        try {
          const out = await callModel(messages, 1600, input.fallback);
          return seal({
            ok: true as const,
            text: out.text,
            lane: "NEXUS Supreme",
            engine: out.engine,
            model: out.model,
            note: `Foundation deep did not answer (${publicError(e)}). House path answered.`,
          });
        } catch (fallbackError) {
          return {
            ok: false as const,
            error: `NEXUS Supreme did not answer (${publicError(fallbackError)}).`,
          };
        }
      }
    }

    // Deep Assist: visitor lane first (browser), then the owner's token, then QAI2, then the backup model.
    if (lane !== "house") {
      const userText = history.filter((m) => m.role === "user").map((m) => m.content).slice(-3).join("\n\n");
      const prompt = [input.extra, input.routeHint, userText].filter(Boolean).join("\n\n") || "Continue.";
      const routed = assistSteps(userText);
      const assistMode = (["fast", "deep", "math", "research", "task", "code", "game"].includes(String(input.mode))
        ? input.mode
        : routed.pick.kind === "code"
          ? "code"
          : routed.pick.kind === "logic"
            ? "math"
            : routed.pick.kind === "research"
              ? "research"
              : "deep") as "fast" | "deep" | "math" | "research" | "task" | "code" | "game";
      const budget = linkSignals([AbortSignal.timeout(RACE_MS)]);
      const deepModel = qaiDeepModel();
      try {
        const { runWorkerModels } = await import("./engines/puter-lanes.ts");
        const workerCtl = linkSignals([budget.signal, AbortSignal.timeout(10000)]);
        const hit = await runWorkerModels(prompt, routed.pick.models, workerCtl.signal);
        budget.abort();
        return seal({
          ok: true as const,
          text: hit.text,
          lane: routed.pick.label,
          engine: hit.engine as Engine,
          model: hit.model,
          note: routed.pick.label,
        });
      } catch {
        /* research tool, then QAI2 */
      }
      if (routed.steps.some((step) => step.via === "argon")) {
        try {
          const { runArgonLane } = await import("./engines/puter-lanes.ts");
          const argonCtl = linkSignals([budget.signal, AbortSignal.timeout(10000)]);
          const hit = await runArgonLane(prompt, assistMode, argonCtl.signal);
          budget.abort();
          return seal({
            ok: true as const,
            text: hit.text,
            lane: routed.pick.label,
            engine: hit.engine as Engine,
            model: hit.model,
            note: routed.pick.label,
          });
        } catch {
          /* QAI2, then backup */
        }
      }
      try {
        const out = await callModel(messages, 1200, input.fallback, budget.signal, deepModel);
        budget.abort();
        return seal({
          ok: true as const,
          text: out.text,
          lane: routed.pick.label,
          engine: out.engine,
          model: out.model,
          note: out.engine === "qai2-v21" ? `${routed.pick.label} · QAI2` : `${routed.pick.label} · backup`,
        });
      } catch (e) {
        budget.abort();
        return { ok: false as const, error: `Deep Assist did not answer (${publicError(e)}).` };
      }
    }

    const out = await callModel(messages, advanced ? 1600 : 900, input.fallback);
    return seal({ ok: true as const, text: out.text, lane: laneName, engine: out.engine, model: out.model });
  } catch (e) {
    return { ok: false as const, error: publicError(e) };
  }
}

function blockedHost(host: string) {
  const h = host.toLowerCase().replace(/\.+$/, "");
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h === "0.0.0.0") return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168))
      return true;
  }
  return h === "::1" || h.startsWith("[");
}

export function assertPublicUrl(raw: string) {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error("That is not a web address");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only public web pages");
  if (u.username || u.password) throw new Error("Addresses with passwords are blocked");
  if (blockedHost(u.hostname)) throw new Error("That address is not a public page");
  return u.toString();
}

export async function readPublicPage(raw: string) {
  let current = assertPublicUrl(raw);
  let res: Response | null = null;
  for (let hop = 0; hop < 3; hop++) {
    res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(60000),
      headers: { Accept: "text/html,text/plain,*/*", "User-Agent": "NexusSiteAgent/1.0" },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) break;
      current = assertPublicUrl(new URL(loc, current).toString());
      continue;
    }
    break;
  }
  if (!res) throw new Error("Page did not answer");
  const html = (await res.text()).slice(0, 350_000);
  const title = (html.match(/<title[^>]*>([^<]{0,180})/i)?.[1] || "").replace(/\s+/g, " ").trim();
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&/g, "&")
    .replace(/</g, "<")
    .replace(/>/g, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 10000);
  const links: { href: string; text: string }[] = [];
  const re = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && links.length < 10) {
    try {
      const href = new URL(m[1], current).toString();
      if (!/^https?:/i.test(href)) continue;
      const label = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
      if (label) links.push({ href, text: label });
    } catch {
      /* skip bad href */
    }
  }
  return { ok: true as const, url: current, status: res.status, title: title || current, text, links };
}

export function pullHtml(text: string) {
  const fenced = text.match(/```html\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const t = text.trim();
  if (/^<!doctype html/i.test(t) || /^<html[\s>]/i.test(t)) return t;
  return "";
}

export async function chamberStoryboard(prompt: string) {
  const text = prompt.trim().slice(0, 800);
  if (!text) return { ok: false as const, error: "Say what the clip should show." };
  try {
    const seen = await callGemini(
      [
        {
          role: "system",
          content: "Write a four-beat visual storyboard for a short silent clip. One sentence per beat. No brand names.",
        },
        { role: "user", content: text },
      ],
      280,
    );
    return { ok: true as const, text: seen.text };
  } catch (e) {
    return { ok: false as const, error: publicError(e) };
  }
}

export async function chamberImage() {
  return {
    ok: false as const,
    error: "Pictures are made from the chat request.",
  };
}

export async function chamberVideo() {
  return {
    ok: false as const,
    error: "Clips are made from the chat request.",
  };
}

function scrub(message: string, secret: string) {
  const raw = secret ? message.split(secret).join("••••") : message;
  return clip(raw.replace(/https?:\/\/\S+/gi, ""), 180) || "That key was not accepted";
}

async function getJson(url: string, headers: Record<string, string>) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(60000) });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { res, data };
}

/** Check a key the person pasted. The key is not stored here and is not returned. */
export async function probeConnector(id: string, key: string, extra: string) {
  const secret = key.trim();
  const host = extra.trim();
  if (id !== "ollama" && secret.length < 8) return { ok: false as const, error: "Paste your own key first" };
  try {
    if (id === "gdrive") {
      const { res, data } = await getJson("https://www.googleapis.com/drive/v3/about?fields=user", {
        Authorization: `Bearer ${secret}`,
      });
      const user = data.user as { emailAddress?: string; displayName?: string } | undefined;
      if (!res.ok || !user) return { ok: false as const, error: "Google Drive did not accept that token" };
      return { ok: true as const, detail: user.displayName || user.emailAddress || "Google Drive connected" };
    }
    if (id === "github") {
      const { res, data } = await getJson("https://api.github.com/user", {
        Authorization: `Bearer ${secret}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "Nexus-QAI2",
      });
      if (!res.ok || !data.login) return { ok: false as const, error: "GitHub did not accept that token" };
      return { ok: true as const, detail: "GitHub connected as " + String(data.login) };
    }
    if (id === "vercel") {
      const { res, data } = await getJson("https://api.vercel.com/v2/user", { Authorization: `Bearer ${secret}` });
      const user = (data.user as { username?: string } | undefined)?.username;
      if (!res.ok || !user) return { ok: false as const, error: "Vercel did not accept that token" };
      return { ok: true as const, detail: "Vercel connected as " + user };
    }
    if (id === "notion") {
      const { res, data } = await getJson("https://api.notion.com/v1/users/me", {
        Authorization: `Bearer ${secret}`,
        "Notion-Version": "2022-06-28",
      });
      if (!res.ok) return { ok: false as const, error: "Notion did not accept that token" };
      return { ok: true as const, detail: "Notion connected" + (data.name ? " as " + String(data.name) : "") };
    }
    if (id === "n8n") {
      const base = assertPublicUrl(host).replace(/\/$/, "");
      const { res } = await getJson(base + "/api/v1/workflows?limit=1", { "X-N8N-API-KEY": secret });
      if (!res.ok) return { ok: false as const, error: "n8n did not accept that key" };
      return { ok: true as const, detail: "n8n connected" };
    }
    if (id === "ibm") {
      const login = await fetch("https://auth.quantum-computing.ibm.com/api/users/loginWithToken", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiToken: secret }),
        signal: AbortSignal.timeout(60000),
      });
      if (login.ok) return { ok: true as const, detail: "IBM Quantum token accepted" };
      const me = await fetch("https://quantum.cloud.ibm.com/api/users/me", {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(60000),
      });
      if (me.ok) return { ok: true as const, detail: "IBM Quantum token accepted" };
      return { ok: false as const, error: "IBM did not accept that token. Make a new one on your IBM account." };
    }
    if (id === "huggingface") {
      const { res, data } = await getJson("https://huggingface.co/api/whoami-v2", { Authorization: `Bearer ${secret}` });
      if (!res.ok || !data.name) return { ok: false as const, error: "Hugging Face did not accept that token" };
      return { ok: true as const, detail: "Hugging Face connected as " + String(data.name) };
    }
    if (id === "wordpress") {
      const site = assertPublicUrl(host).replace(/\/$/, "");
      const { res } = await getJson(site + "/wp-json/wp/v2/users/me", { Authorization: `Basic ${btoa(secret)}` });
      if (!res.ok) return { ok: false as const, error: "WordPress did not accept that password" };
      return { ok: true as const, detail: "WordPress connected" };
    }
    if (id === "linear") {
      const res = await fetch("https://api.linear.app/graphql", {
        method: "POST",
        headers: { Authorization: secret, "Content-Type": "application/json" },
        body: JSON.stringify({ query: "{ viewer { name } }" }),
        signal: AbortSignal.timeout(60000),
      });
      const data = (await res.json().catch(() => ({}))) as { data?: { viewer?: { name?: string } } };
      if (!res.ok || !data.data?.viewer) return { ok: false as const, error: "Linear did not accept that key" };
      return { ok: true as const, detail: "Linear connected as " + (data.data.viewer.name || "you") };
    }
    if (id === "slack") {
      const { res, data } = await getJson("https://slack.com/api/auth.test", { Authorization: `Bearer ${secret}` });
      if (!res.ok || data.ok !== true) return { ok: false as const, error: "Slack did not accept that token" };
      return { ok: true as const, detail: "Slack connected" };
    }
    if (id === "dropbox") {
      const res = await fetch("https://api.dropboxapi.com/2/users/get_current_account", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) return { ok: false as const, error: "Dropbox did not accept that token" };
      return { ok: true as const, detail: "Dropbox connected" };
    }
    if (id === "cloudflare") {
      const { res, data } = await getJson("https://api.cloudflare.com/client/v4/user/tokens/verify", {
        Authorization: `Bearer ${secret}`,
      });
      if (!res.ok || data.success !== true) return { ok: false as const, error: "Cloudflare did not accept that token" };
      return { ok: true as const, detail: "Cloudflare token verified" };
    }
    if (id === "figma") {
      const { res, data } = await getJson("https://api.figma.com/v1/me", { "X-Figma-Token": secret });
      if (!res.ok || !data.email) return { ok: false as const, error: "Figma did not accept that token" };
      return { ok: true as const, detail: "Figma connected" };
    }
    if (id === "ollama") {
      const base = assertPublicUrl(host || "https://ollama.com").replace(/\/$/, "");
      const headers: Record<string, string> = {};
      if (secret) headers.Authorization = `Bearer ${secret}`;
      const { res } = await getJson(base + "/api/tags", headers);
      if (!res.ok) return { ok: false as const, error: "Ollama did not answer at that address" };
      return { ok: true as const, detail: "Ollama connected" };
    }
    return { ok: false as const, error: "That connector is not in this build" };
  } catch (e) {
    return { ok: false as const, error: scrub(e instanceof Error ? e.message : "Could not reach that service", secret) };
  }
}
