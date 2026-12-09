/**
 * Server-only Q-Link bridge.
 * Consults lanes after a QAI2 draft. On any failure the draft is the answer.
 */
import { geminiKeyFromEnv } from "../../../lib/gemini-models.js";
import {
  blobStore,
  loadRecord,
  saveRecord,
  type QLinkUsage,
  type StoreIO,
} from "../private-store.ts";
import { isSecret, isUnguessableCode } from "../nexus-identity.ts";
import {
  dailyCap,
  dayKey,
  enabledLanes,
  geminiGenerateBody,
  modelsForLanes,
  QLINK_LABEL,
} from "./models.ts";
import { sanitizeInbound } from "./sanitize.ts";
import { evidencePrompt, synthesisPrompt } from "./synthesize.ts";
import { shouldConsultQLink } from "./trigger.ts";

if (typeof window !== "undefined") {
  throw new Error("Q-Link bridge is server-only");
}

export type QLinkIdentity = { code: string; secret: string };

export type QLinkResult = {
  skipped?: boolean;
  consulted: boolean;
  text: string;
  label?: string;
  note?: string;
};

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type ConsultInput = {
  draft: string;
  userText: string;
  identity?: QLinkIdentity;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  now?: number;
  usage?: QLinkUsage;
  onUsage?: (next: QLinkUsage) => void;
  log?: (note: string) => void;
  askQai2?: (prompt: string) => Promise<string>;
  store?: StoreIO;
};

const LANE_MS = 8000;
const TOTAL_MS = 12000;

function usageAllows(usage: QLinkUsage, cap: number, now: number): boolean {
  const day = dayKey(now);
  const count = usage.day === day ? usage.count : 0;
  return count < cap;
}

function bump(usage: QLinkUsage, now: number): QLinkUsage {
  const day = dayKey(now);
  const count = usage.day === day ? usage.count : 0;
  return { day, count: count + 1 };
}

async function defaultAsk(prompt: string): Promise<string> {
  const base = (process.env.QAI2_API_URL || process.env.QAI2_BASE || "").replace(/\/$/, "");
  if (!base) throw new Error("QAI2 is not configured");
  const model = process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";
  const messages = [{ role: "user", content: prompt }];
  let last = "QAI2 did not answer";
  for (const url of [`${base}/api/chat`, `${base}/v1/chat/completions`]) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: false, messages }),
      signal: AbortSignal.timeout(20000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      message?: { content?: string };
      choices?: { message?: { content?: string } }[];
      reply?: string;
    };
    if (!res.ok) {
      last = "QAI2 did not answer";
      continue;
    }
    const text = data.message?.content || data.choices?.[0]?.message?.content || data.reply || "";
    if (String(text).trim()) return String(text).trim();
  }
  throw new Error(last);
}

async function callLane(model: string, prompt: string, key: string, fetchImpl: FetchLike, signal: AbortSignal): Promise<string> {
  const res = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(geminiGenerateBody(model, prompt)),
      signal,
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  if (!res.ok) throw new Error("lane");
  const text = (data.candidates?.[0]?.content?.parts || []).map((part) => part.text || "").join("").trim();
  if (!text) throw new Error("empty");
  return text;
}

export async function consultQLink(input: ConsultInput): Promise<QLinkResult> {
  const draft = String(input.draft || "");
  const keep = (): QLinkResult => ({ consulted: false, text: draft });
  const trigger = shouldConsultQLink({ userText: input.userText, draft });
  if (!trigger.consult) return keep();

  const env = input.env || process.env;
  const key = geminiKeyFromEnv(env);
  const cap = dailyCap(env);
  if (!key || cap == null) return { skipped: true, consulted: false, text: draft };

  const identity = input.identity;
  if (!identity || !isUnguessableCode(identity.code) || !isSecret(identity.secret)) {
    return { skipped: true, consulted: false, text: draft };
  }

  const now = input.now ?? Date.now();
  let usage = input.usage || { day: "", count: 0 };
  let persist: ((next: QLinkUsage, note?: string) => Promise<void>) | null = null;
  if (!input.usage) {
    try {
      const store = input.store || blobStore();
      const loaded = await loadRecord(store, identity.code, identity.secret);
      if (!loaded.record) return { skipped: true, consulted: false, text: draft };
      usage = loaded.record.qlinkUsage || usage;
      const record = loaded.record;
      persist = async (next, note) => {
        record.qlinkUsage = next;
        if (note) record.qlinkNotes = [...(record.qlinkNotes || []), { ts: now, note }].slice(-50);
        await saveRecord(store, identity.code, record);
      };
    } catch {
      return { skipped: true, consulted: false, text: draft };
    }
  }
  if (!usageAllows(usage, cap, now)) return { skipped: true, consulted: false, text: draft };

  const nextUsage = bump(usage, now);
  input.onUsage?.(nextUsage);
  if (persist) await persist(nextUsage).catch(() => undefined);

  const secrets = { code: identity.code, secret: identity.secret };
  const prompt = evidencePrompt(input.userText, draft, secrets);
  const fetchImpl = input.fetchImpl || fetch;
  const lanes = modelsForLanes(enabledLanes(env.QLINK_LANES));
  const started = Date.now();
  let evidence = "";
  for (const model of lanes) {
    const left = TOTAL_MS - (Date.now() - started);
    if (left < 400) break;
    const signal = AbortSignal.timeout(Math.min(LANE_MS, left));
    try {
      evidence = sanitizeInbound(await callLane(model, prompt, key, fetchImpl, signal));
      if (evidence) break;
    } catch {
      evidence = "";
    }
  }
  if (!evidence) return keep();

  try {
    const ask = input.askQai2 || defaultAsk;
    const text = (await ask(synthesisPrompt(draft, evidence, secrets))).trim();
    if (!text) return keep();
    const note = `Q-Link consulted (${trigger.reason}).`;
    input.log?.(note);
    if (persist) await persist(nextUsage, note).catch(() => undefined);
    return { consulted: true, text, label: QLINK_LABEL, note };
  } catch {
    return keep();
  }
}
