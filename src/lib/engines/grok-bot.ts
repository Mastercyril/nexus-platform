/**
 * Nexus Grok-bot — YOUR version, powered by QAI2 (josephdougherty483/qai2).
 * Same host as house chat. Argon/Puter are NOT required and are not called here.
 */

import { GROK_BOT_SYS } from "../prompts.ts";
import { isCasualChatPrompt } from "../reply-style.ts";

const QAI2_BASE = (process.env.QAI2_BASE || "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run").replace(/\/$/, "");
const QAI2_MODEL = process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";

export type GrokBotResult = {
  text: string;
  engine: "grok-bot-qai2";
  model: string;
  steps: string[];
};

type ChatMsg = { role: "system" | "user" | "assistant"; content: string };

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) : s;
}

export { GROK_BOT_SYS };

function extractText(data: unknown): string {
  const d = data as {
    message?: { content?: unknown };
    choices?: { message?: { content?: string } }[];
    result?: { message?: { content?: unknown }; text?: unknown };
  };
  const openai = d?.choices?.[0]?.message?.content || "";
  if (openai.trim()) return openai;
  const content = d?.message?.content ?? d?.result?.message?.content ?? d?.result?.text;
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

async function callQai2(messages: ChatMsg[]): Promise<string> {
  const attempts: { url: string; body: unknown }[] = [
    { url: `${QAI2_BASE}/api/chat`, body: { model: QAI2_MODEL, stream: false, messages } },
    { url: `${QAI2_BASE}/v1/chat/completions`, body: { model: QAI2_MODEL, stream: false, messages } },
  ];
  const budget = AbortSignal.timeout(25000);
  const last = "QAI2 did not answer";
  const controllers = attempts.map(() => new AbortController());
  const onAbort = () => controllers.forEach((c) => c.abort());
  if (budget.aborted) onAbort();
  else budget.addEventListener("abort", onAbort, { once: true });
  try {
    return await new Promise<string>((resolve, reject) => {
      let left = attempts.length;
      const errors: string[] = [];
      attempts.forEach((attempt, index) => {
        void fetch(attempt.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(attempt.body),
          signal: controllers[index].signal,
        })
          .then(async (res) => {
            const data = (await res.json().catch(() => ({}))) as { error?: string | { message?: string } };
            if (!res.ok) {
              const err = typeof data.error === "string" ? data.error : data.error?.message;
              throw new Error(res.status === 404 ? "QAI2 path is not on that host" : err || `QAI2 HTTP ${res.status}`);
            }
            const text = extractText(data).trim();
            if (!text) throw new Error("QAI2 returned an empty reply");
            controllers.forEach((c, j) => {
              if (j !== index) c.abort();
            });
            resolve(text);
          })
          .catch((e) => {
            errors.push(e instanceof Error ? e.message : String(e));
            left -= 1;
            if (left === 0) reject(new Error(errors[errors.length - 1] || last));
          });
      });
    });
  } finally {
    budget.removeEventListener("abort", onAbort);
  }
}

/** Grok-bot turn on QAI2 only. */
export async function runGrokBot(prompt: string, history: ChatMsg[] = []): Promise<GrokBotResult> {
  let sys = GROK_BOT_SYS;
  try {
    const { currentPrompt } = await import("../self-edit/engine.ts");
    sys = currentPrompt("prompts/grok-bot", GROK_BOT_SYS);
  } catch {
    sys = GROK_BOT_SYS;
  }
  try {
    const { recallCodexForPrompt, scheduleCodexSync } = await import("../codex/recall.server.ts");
    scheduleCodexSync();
    const recall = isCasualChatPrompt(prompt) ? { triggered: false, block: "" } : recallCodexForPrompt(prompt);
    if (recall.triggered) sys += recall.block;
  } catch {
    /* knowledge is best effort */
  }
  try {
    const { encodePromptContext } = await import("../../../api/_lib/bit-encode.mjs");
    const encoded = encodePromptContext(prompt);
    if (encoded.triggered) sys += encoded.block;
  } catch {
    /* encoding helper is best effort */
  }
  const messages: ChatMsg[] = [
    { role: "system", content: sys },
    ...history.filter((m) => m.role === "user" || m.role === "assistant").slice(-10),
  ];
  if (!messages.some((m) => m.role === "user" && m.content === prompt)) {
    messages.push({ role: "user", content: clip(prompt, 12000) });
  }
  const text = await callQai2(messages);
  return {
    text,
    engine: "grok-bot-qai2",
    model: QAI2_MODEL,
    steps: ["QAI2 Grok-bot"],
  };
}

export function grokBotConfigured() {
  return Boolean(QAI2_BASE && QAI2_MODEL);
}
