/** Gemini lanes. House chat is QAI2. These lanes never call QAI.
 *  Vercel AI Gateway first (AI_GATEWAY_API_KEY / CHAMBER_TOKEN).
 *  Direct Gemini second. Gemini 4 needs gateway credit; Flash is the free-tier answer.
 */
if (typeof window !== "undefined") {
  throw new Error("Gemini lanes are server-only");
}

export type GeminiLane = "carbon" | "hydrogen" | "argon" | "neon";

const FLASH = "google/gemini-2.5-flash";
const FLASH_LITE = "google/gemini-2.5-flash-lite";
/** Deep Assist / free path: prefer Flash family (reliable free tier). Named lanes keep identity for routing. */
const MODELS: Record<GeminiLane, string[]> = {
  hydrogen: [FLASH, FLASH_LITE, "google/gemini-2.0-flash"],
  neon: [FLASH, FLASH_LITE, "google/gemini-2.0-flash"],
  carbon: [FLASH, FLASH_LITE, "google/gemini-2.0-flash"],
  argon: [FLASH, FLASH_LITE, "google/gemini-2.0-flash"],
};
const DIRECT: Record<GeminiLane, string[]> = {
  hydrogen: ["gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-2.0-flash"],
  neon: ["gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-2.0-flash"],
  carbon: ["gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-2.0-flash"],
  argon: ["gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-2.0-flash"],
};

function gatewayKey() {
  return process.env.AI_GATEWAY_API_KEY?.trim() || process.env.CHAMBER_TOKEN?.trim() || "";
}
function directKey() {
  return process.env.GEMINI_API_KEY?.trim() || process.env.GEMINI_MEDIA_API_KEY?.trim() || "";
}
function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) : s;
}

export function geminiLanesReady() {
  return Boolean(gatewayKey() || directKey());
}

async function callGateway(model: string, prompt: string, system: string) {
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
      temperature: 0.4,
    }),
    signal: AbortSignal.timeout(25000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    choices?: { message?: { content?: string } }[];
  };
  if (!res.ok) throw new Error(clip(data.error?.message || `Gateway HTTP ${res.status}`, 180));
  const text = data.choices?.[0]?.message?.content?.trim() || "";
  if (!text) throw new Error("Empty reply");
  return text;
}

async function callDirect(model: string, prompt: string, system: string) {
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
        generationConfig: { maxOutputTokens: 1200, temperature: 0.4 },
      }),
      signal: AbortSignal.timeout(25000),
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  if (!res.ok) throw new Error(clip(data.error?.message || `Gemini HTTP ${res.status}`, 180));
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Empty reply");
  return text;
}

async function callHydrogenMcp(task: string) {
  const url = process.env.HYDROGEN_MCP_URL?.trim() || process.env.ARGON_MCP_URL?.trim() || "";
  if (!url) throw new Error("Hydrogen MCP URL is not set");
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "argon_delegate", arguments: { task, thinking: "low", max_words: 400 } },
    }),
    signal: AbortSignal.timeout(25000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    result?: { isError?: boolean; content?: { text?: string }[] };
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(`Hydrogen MCP HTTP ${res.status}`);
  const text = data.result?.content?.[0]?.text?.trim() || "";
  if (!text) throw new Error(data.error?.message || "Empty Hydrogen MCP reply");
  if (data.result?.isError || /credits left|upgrade your plan|argon error/i.test(text)) {
    throw new Error(clip(text, 180));
  }
  return text;
}

export async function runGeminiLane(lane: GeminiLane, prompt: string, system: string) {
  if (!geminiLanesReady()) throw new Error("Lane key is not set. QAI chat was not called.");
  const errors: string[] = [];
  if (lane === "hydrogen") {
    try {
      const text = await callHydrogenMcp(prompt);
      return { text, model: "deep-research-mcp", note: "Chamber One · Deep Research MCP. QAI was not called." };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "hydrogen mcp");
    }
  }
  if (gatewayKey()) {
    for (const model of MODELS[lane]) {
      try {
        const text = await callGateway(model, prompt, system);
        const usedFlash = model === FLASH;
        return {
          text,
          model,
          note: usedFlash
            ? `${lane} used Gemini Flash on the Vercel AI Gateway. Gemini 4 needs gateway credit. QAI was not called.`
            : `${lane} · ${model}. QAI was not called.`,
        };
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "gateway");
      }
    }
  }
  if (directKey()) {
    for (const model of DIRECT[lane]) {
      try {
        const text = await callDirect(model, prompt, system);
        return { text, model, note: `${lane} · ${model} direct. QAI was not called.` };
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "direct");
      }
    }
  }
  throw new Error(clip(errors[errors.length - 1] || "That lane did not answer", 180));
}
