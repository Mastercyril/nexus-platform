/**
 * Grok-bot style agent for Nexus (hosted on Vercel with the main app).
 * Uses Argon MCP tools for bulk research/code/reasoning, then returns one answer.
 * Independent of house QAI2 — if Argon is out of usage, throws so the chamber
 * can fall back to QAI2 without mixing Puter into house mode.
 */

export type GrokBotResult = {
  text: string;
  engine: "grok-bot-argon";
  model: string;
  steps: string[];
};

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) : s;
}

function argonMcpUrl() {
  const key = (process.env.ARGON_MCP_KEY || "").trim();
  const base = (process.env.ARGON_MCP_URL || "https://argon-mcp-live.puter.work/mcp").replace(/\/$/, "");
  if (key && !base.includes("key=")) return `${base}?key=${encodeURIComponent(key)}`;
  return base.includes("key=") ? base : "";
}

async function argonTool(name: string, args: Record<string, unknown>): Promise<string> {
  const url = argonMcpUrl();
  if (!url) throw new Error("Grok bot needs Argon MCP (ARGON_MCP_KEY)");

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now() % 1_000_000,
      method: "tools/call",
      params: { name, arguments: args },
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    result?: { content?: { text?: string }[]; isError?: boolean };
  };
  if (!res.ok) throw new Error(data.error?.message || `Argon HTTP ${res.status}`);
  if (data.error?.message) throw new Error(data.error.message);
  const text = (data.result?.content || []).map((p) => p.text || "").join("\n").trim();
  if (!text) throw new Error("Grok bot got an empty tool result");
  if (data.result?.isError) throw new Error(clip(text, 220));
  return text;
}

function classify(prompt: string): "research" | "code" | "math" | "delegate" {
  const p = prompt.toLowerCase();
  if (/\b(search|research|news|who is|what is|latest|cite|source|web)\b/.test(p)) return "research";
  if (/\b(code|function|bug|refactor|typescript|python|api|unity|script)\b/.test(p)) return "code";
  if (/\b(math|prove|equation|integral|solve|logic|derive)\b/.test(p)) return "math";
  return "delegate";
}

/**
 * One-shot agentic turn (Grok-bot style): pick the best Argon tool, run it, return.
 */
export async function runGrokBot(prompt: string): Promise<GrokBotResult> {
  const q = clip(prompt, 14000);
  const kind = classify(q);
  const steps: string[] = [];

  let text = "";
  if (kind === "research") {
    steps.push("Argon research");
    text = await argonTool("argon_research", { query: q, depth: "standard" });
  } else if (kind === "code") {
    steps.push("Argon code");
    text = await argonTool("argon_code", { task: q });
  } else if (kind === "math") {
    steps.push("Argon reason (math)");
    text = await argonTool("argon_reason", { problem: q, style: "math-steps" });
  } else {
    steps.push("Argon delegate");
    text = await argonTool("argon_delegate", { task: q });
  }

  return {
    text,
    engine: "grok-bot-argon",
    model: "argon-grok-bot",
    steps,
  };
}

export function grokBotConfigured() {
  return Boolean(argonMcpUrl());
}
