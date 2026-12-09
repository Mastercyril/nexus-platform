import { geminiKeyFromEnv, geminiStatusRetries, orderedGeminiModels, readableUpstreamError, textGenerationConfig } from "../../../lib/gemini-models.js";
import { argonMcpUrl } from "./puter-lanes";

/** Gemini lanes. House chat is QAI2. These lanes never call QAI.
 *  Vercel AI Gateway first (AI_GATEWAY_API_KEY / CHAMBER_TOKEN).
 *  Direct Gemini second, walking the ordered model fallback.
 */
if (typeof window !== "undefined") {
  throw new Error("Gemini lanes are server-only");
}

export type GeminiLane = "carbon" | "hydrogen" | "argon" | "neon";

function modelList() {
  return orderedGeminiModels(process.env.GEMINI_MODEL);
}
function gatewayModels() {
  return modelList().map((model) => (model.startsWith("google/") ? model : `google/${model}`));
}

function gatewayKey() {
  return process.env.AI_GATEWAY_API_KEY?.trim() || process.env.CHAMBER_TOKEN?.trim() || "";
}
function directKey() {
  return geminiKeyFromEnv(process.env);
}
function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) : s;
}

export function geminiLanesReady() {
  return Boolean(gatewayKey() || directKey());
}

async function callGateway(model: string, prompt: string, system: string, signal?: AbortSignal) {
  const res = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${gatewayKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        ...(system ? [{ role: "system", content: system }] : []),
        { role: "user", content: prompt.slice(0, 12000) },
      ],
      max_tokens: 1200,
    }),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    choices?: { message?: { content?: string } }[];
  };
  if (!res.ok) {
    const err = new Error(readableUpstreamError(res.status, "Gemini backup")) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const text = data.choices?.[0]?.message?.content?.trim() || "";
  if (!text) throw new Error("Empty reply");
  return text;
}

async function callDirect(model: string, prompt: string, system: string, signal?: AbortSignal) {
  const secret = directKey();
  if (!secret) throw new Error("Direct Gemini key is not set");
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(secret)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        contents: [{ role: "user", parts: [{ text: prompt.slice(0, 12000) }] }],
        generationConfig: textGenerationConfig(1200),
      }),
      signal,
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  if (!res.ok) {
    const err = new Error(readableUpstreamError(res.status, "Gemini backup")) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Empty reply");
  return text;
}

async function callHydrogenMcp(task: string, signal?: AbortSignal) {
  const explicit = process.env.HYDROGEN_MCP_URL?.trim() || "";
  const hasArgon = Boolean((process.env.ARGON_MCP_URL || "").trim() || (process.env.ARGON_MCP_KEY || "").trim());
  const argon = hasArgon ? argonMcpUrl() : "";
  const url = explicit || argon;
  if (!url) throw new Error("Hydrogen MCP URL is not set");
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "argon_reason", arguments: { problem: task } },
    }),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as {
    result?: { isError?: boolean; content?: { text?: string }[] };
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(readableUpstreamError(res.status, "Deep Research"));
  const text = data.result?.content?.[0]?.text?.trim() || "";
  if (!text) throw new Error(data.error?.message || "Empty Hydrogen MCP reply");
  if (data.result?.isError || /credits left|upgrade your plan|argon error/i.test(text)) {
    throw new Error(clip(text, 180));
  }
  return text;
}

function laneSignal(outer?: AbortSignal) {
  const local = AbortSignal.timeout(12000);
  if (!outer) return local;
  const child = new AbortController();
  const stop = () => child.abort();
  if (outer.aborted || local.aborted) child.abort();
  outer.addEventListener("abort", stop, { once: true });
  local.addEventListener("abort", stop, { once: true });
  return child.signal;
}

function skipModel(e: unknown) {
  const status = (e as { status?: number })?.status;
  if (typeof status === "number") return geminiStatusRetries(status) || status !== 401;
  return true;
}

export async function runGeminiLane(lane: GeminiLane, prompt: string, system: string, signal?: AbortSignal) {
  if (!geminiLanesReady()) throw new Error("Lane key is not set. QAI chat was not called.");
  const errors: string[] = [];
  if (lane === "hydrogen") {
    try {
      const text = await callHydrogenMcp(prompt, laneSignal(signal));
      return { text, model: "deep-research-mcp", note: "Chamber One · Deep Research MCP. QAI was not called." };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "hydrogen mcp");
    }
  }
  if (gatewayKey()) {
    for (const model of gatewayModels()) {
      if (signal?.aborted) break;
      try {
        const text = await callGateway(model, prompt, system, laneSignal(signal));
        return { text, model, note: `${lane} · ${model}. QAI was not called.` };
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "gateway");
        if (!skipModel(e)) break;
      }
    }
  }
  if (directKey()) {
    for (const model of modelList()) {
      if (signal?.aborted) break;
      try {
        const text = await callDirect(model, prompt, system, laneSignal(signal));
        return { text, model, note: `${lane} · ${model} direct. QAI was not called.` };
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "direct");
        const status = (e as { status?: number }).status;
        if (status === 401) break;
      }
    }
  }
  throw new Error(clip(errors[errors.length - 1] || "That lane did not answer", 180));
}
