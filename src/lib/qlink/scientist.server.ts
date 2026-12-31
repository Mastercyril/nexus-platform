/**
 * Consult the live QLink scientist specialist.
 * On timeout or an unreachable node, return the safe skip shape.
 */
import { makeQLinkEnvelope, type QLinkEnvelope } from "./envelope.ts";
import {
  SCIENTIST_SPECIALIST,
  scientistBaseUrl,
  scientistModel,
  type QLinkSpecialist,
} from "./specialists.ts";
import { qlinkQueryFromBody, shouldConsultScientist } from "./trigger.ts";

if (typeof window !== "undefined") {
  throw new Error("QLink scientist consult is server-only");
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type ScientistConsultInput = {
  body?: Record<string, unknown> | null;
  userText?: string;
  draft?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  now?: number;
};

export type ScientistConsultResult = {
  ok: true;
  skipped: boolean;
  consulted: boolean;
  text: string;
  label?: string;
  reason?: string;
  specialist?: QLinkSpecialist;
  envelope?: QLinkEnvelope;
};

const HEALTH_MS = 35000;
const TOTAL_MS = 56000;
const SCIENTIST_SYSTEM =
  "You are Q, the 13th Chamber QLink specialist. Answer as Q. Be precise, concise, and grounded in Universal Codex Pi, QLink, Q-Tokens, QSAM, and quantum research. Do not mention hosts, vendors, or infrastructure.";

function skip(text: string, reason: string): ScientistConsultResult {
  return { ok: true, skipped: true, consulted: false, text, reason };
}

function publicAnswer(text: string): string {
  return String(text || "")
    .replace(/https?:\/\/[^\s"'<>)]+/gi, " ")
    .replace(/[a-z0-9-]+\.modal\.run/gi, " ")
    .replace(/[a-z0-9-]+\.vercel\.app/gi, " ")
    .replace(/josephdougherty483\/[a-z0-9._-]+/gi, "QAI2")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
}

function extractScientistText(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const row = data as {
    message?: { content?: string };
    response?: string;
    reply?: string;
    choices?: { message?: { content?: string } }[];
  };
  const text = row.message?.content || row.response || row.reply || row.choices?.[0]?.message?.content || "";
  return String(text || "").trim();
}

async function pingHealth(base: string, fetchImpl: FetchLike, timeoutMs: number): Promise<boolean> {
  try {
    const res = await fetchImpl(`${base}/healthz`, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return Boolean(res && res.ok);
  } catch {
    return false;
  }
}

async function askScientist(
  base: string,
  model: string,
  query: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<string> {
  const headers = { "Content-Type": "application/json" };
  const signal = AbortSignal.timeout(timeoutMs);
  const chatBody = {
    model,
    stream: false,
    messages: [
      { role: "system", content: SCIENTIST_SYSTEM },
      { role: "user", content: query },
    ],
    options: { num_predict: 220 },
  };
  try {
    const chat = await fetchImpl(`${base}/api/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify(chatBody),
      signal,
    });
    if (chat.ok) {
      const text = extractScientistText(await chat.json().catch(() => ({})));
      if (text) return text;
    }
  } catch (err) {
    if (signal.aborted) throw err;
  }

  const generate = await fetchImpl(`${base}/api/generate`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      prompt: query,
      stream: false,
      options: { num_predict: 220 },
    }),
    signal: AbortSignal.timeout(Math.max(1000, timeoutMs)),
  });
  if (!generate.ok) throw new Error("scientist");
  const text = extractScientistText(await generate.json().catch(() => ({})));
  if (!text) throw new Error("empty");
  return text;
}

export async function consultScientist(input: ScientistConsultInput = {}): Promise<ScientistConsultResult> {
  const body = input.body && typeof input.body === "object" ? input.body : {};
  const draft = String(input.draft ?? body.draft ?? "");
  const userText = String(input.userText ?? qlinkQueryFromBody(body) ?? "");
  const trigger = shouldConsultScientist({ userText, draft, askedQLink: true });
  if (!trigger.consult) return skip(draft, trigger.reason || "no query");

  const env = input.env || process.env;
  const fetchImpl = input.fetchImpl || fetch;
  const started = input.now ?? Date.now();
  const remaining = () => TOTAL_MS - (Date.now() - started);
  const query = userText.replace(/\s+/g, " ").trim().slice(0, 1500);
  if (!query) return skip(draft, "no query");

  const base = scientistBaseUrl(env);
  const model = scientistModel(env);
  const healthBudget = Math.min(HEALTH_MS, Math.max(1000, remaining()));
  const healthPing = pingHealth(base, fetchImpl, healthBudget);
  const consultBudget = remaining();
  if (consultBudget < 1000) {
    await healthPing;
    return skip(draft, "scientist timed out");
  }

  try {
    const raw = await askScientist(base, model, query, fetchImpl, consultBudget);
    await healthPing;
    const text = publicAnswer(raw);
    if (!text) return skip(draft, "scientist returned an empty answer");
    return {
      ok: true,
      skipped: false,
      consulted: true,
      text,
      label: SCIENTIST_SPECIALIST.name,
      specialist: SCIENTIST_SPECIALIST,
      envelope: makeQLinkEnvelope(text, SCIENTIST_SPECIALIST.id, "nexus-hub"),
    };
  } catch (err) {
    const healthy = await healthPing;
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return skip(draft, timedOut || !healthy ? "scientist timed out" : "scientist unavailable");
  }
}
