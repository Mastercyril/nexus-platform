/**
 * Secondary Deep Assist workers.
 * Fable uses the claude-fable-5-2 family. Carbon uses gemini-4-carbon.
 * Both go through the nexusxo worker. Argon runs only when ARGON_MCP_KEY is set.
 * House chat never imports this file. Names of the host stay out of user-facing errors.
 */

export type PuterLaneKind = "fable" | "carbon" | "argon";

export type PuterResult = {
  text: string;
  engine: "puter-argon" | "puter-fable" | "chamber-carbon";
  model: string;
  tool?: string;
};

const FABLE_MODELS = ["claude-fable-5-2", "claude-fable-5-2-fast", "anthropic/claude-fable-5-2"];
const CARBON_MODELS = ["gemini-4-carbon", "google/gemini-4-carbon"];
export const DEFAULT_ARGON_MCP = "https://argon-mcp-live.puter.work/mcp";

/** Chamber sites have no API. Deep Assist uses the browser chat lane instead. */
function blockedChamberSite(url: string) {
  return /https?:\/\/(13thchamber|13thchamberinc)\.puter\.site\b/i.test(url);
}

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) : s;
}

function workerToken() {
  return (process.env.PUTER_API_TOKEN || process.env.PUTER_TOKEN || "").trim();
}

/**
 * ARGON_MCP_URL alone is enough. ARGON_MCP_KEY is optional and appended when set.
 * With neither env var, deep mode still uses the default Argon host.
 */
export function argonMcpUrl(env: NodeJS.ProcessEnv = process.env) {
  const configured = String(env.ARGON_MCP_URL || "").trim();
  const key = String(env.ARGON_MCP_KEY || "").trim();
  const base = (configured || DEFAULT_ARGON_MCP).replace(/\/$/, "");
  if (key && !/[?&]key=/.test(base)) return `${base}${base.includes("?") ? "&" : "?"}key=${encodeURIComponent(key)}`;
  return base;
}

export function argonConfigured(env: NodeJS.ProcessEnv = process.env) {
  return Boolean(argonMcpUrl(env));
}

export function argonToolFor(mode: string) {
  if (mode === "research") return { name: "argon_research", args: (prompt: string) => ({ query: prompt, depth: "standard" }) };
  if (mode === "code" || mode === "game") return { name: "argon_code", args: (prompt: string) => ({ task: prompt }) };
  if (mode === "math") return { name: "argon_reason", args: (prompt: string) => ({ problem: prompt, style: "math-steps" }) };
  return { name: "argon_reason", args: (prompt: string) => ({ problem: prompt }) };
}

function nexusxoOrigin() {
  const origin = (process.env.NEXUSXO_ORIGIN || "https://nexusxo.puter.site").replace(/\/$/, "");
  if (blockedChamberSite(origin)) throw new Error("That Chamber site has no API");
  return origin;
}

function isQuotaError(msg: string) {
  return /quota|rate.?limit|usage|billing|payment|402|429|insufficient|out of (credits|usage)/i.test(msg);
}

function retryStatus(status: number) {
  return status === 400 || status === 403 || status === 404 || status === 429 || status >= 500;
}

async function argonTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<PuterResult> {
  const url = argonMcpUrl();
  if (!url) throw new Error("Argon is not configured");

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now() % 1_000_000,
      method: "tools/call",
      params: { name, arguments: args },
    }),
    signal,
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: number };
    result?: { content?: { type?: string; text?: string }[]; isError?: boolean };
  };

  if (!res.ok) {
    const msg = data.error?.message || "";
    if (isQuotaError(msg) || res.status === 402 || res.status === 429) throw new Error("Deep Research usage exhausted");
    if (res.status === 401) throw new Error("Deep Research refused the credentials");
    if (res.status >= 500) throw new Error("Deep Research is temporarily unavailable");
    throw new Error(msg || "Deep Research did not answer");
  }
  if (data.error?.message) {
    if (isQuotaError(data.error.message)) throw new Error("Deep Research usage exhausted");
    throw new Error(data.error.message);
  }

  const text = (data.result?.content || [])
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("\n")
    .trim();
  if (!text) throw new Error("Argon returned an empty reply");
  if (data.result?.isError) throw new Error(clip(text, 220));
  return { text, engine: "puter-argon", model: "deep-research", tool: name };
}

async function nexusxoChat(
  models: string[],
  prompt: string,
  engine: "puter-fable" | "chamber-carbon",
  signal?: AbortSignal,
): Promise<PuterResult> {
  const token = workerToken();
  if (!token) throw new Error("Deep Assist worker is not configured");
  let last = "Deep Assist worker did not answer";
  for (const model of models) {
    if (signal?.aborted) break;
    try {
      const res = await fetch("https://api.puter.com/drivers/call", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          Origin: nexusxoOrigin(),
        },
        body: JSON.stringify({
          interface: "puter-chat-completion",
          method: "complete",
          args: {
            messages: [{ role: "user", content: clip(prompt, 12000) }],
            model,
          },
        }),
        signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: { message?: string };
        result?: { message?: { content?: unknown }; text?: string };
      };
      if (retryStatus(res.status) || data.success === false) {
        last = data.error?.message || `worker HTTP ${res.status}`;
        if (isQuotaError(last)) throw new Error("Deep Assist usage exhausted");
        continue;
      }
      if (!res.ok) {
        last = data.error?.message || `worker HTTP ${res.status}`;
        if (res.status === 401) throw new Error("Deep Assist worker rejected the token");
        continue;
      }
      const content = data.result?.message?.content;
      const text =
        (typeof content === "string" && content) ||
        (Array.isArray(content)
          ? content
              .map((part) =>
                part && typeof part === "object" && "text" in part ? String((part as { text?: string }).text || "") : "",
              )
              .join("")
          : "") ||
        (typeof data.result?.text === "string" ? data.result.text : "");
      if (text.trim()) return { text: text.trim(), engine, model };
      last = "Empty Deep Assist reply";
    } catch (e) {
      if (signal?.aborted) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      if (isQuotaError(msg) || /rejected the token/i.test(msg)) throw e;
      last = msg;
    }
  }
  throw new Error(clip(last.replace(/puter/gi, "worker"), 180));
}

export async function runFableLane(prompt: string, signal?: AbortSignal) {
  return nexusxoChat(FABLE_MODELS, prompt, "puter-fable", signal);
}

/** Owner-token lane. Model ids stay internal. */
export async function runWorkerModels(prompt: string, models: string[], signal?: AbortSignal) {
  const list = models.map((model) => model.trim()).filter(Boolean).slice(0, 6);
  if (!list.length) throw new Error("Deep Assist worker is not configured");
  return nexusxoChat(list, prompt, "puter-fable", signal);
}

export async function runCarbonLane(prompt: string, signal?: AbortSignal) {
  return nexusxoChat(CARBON_MODELS, prompt, "chamber-carbon", signal);
}

export async function runArgonLane(
  prompt: string,
  mode: "fast" | "deep" | "math" | "research" | "task" | "code" | "game" = "deep",
  signal?: AbortSignal,
) {
  const text = clip(prompt, 14000);
  const tool = argonToolFor(mode);
  const timer = AbortSignal.timeout(15000);
  const child = new AbortController();
  const stop = () => child.abort();
  if (timer.aborted || signal?.aborted) child.abort();
  timer.addEventListener("abort", stop, { once: true });
  signal?.addEventListener("abort", stop, { once: true });
  return argonTool(tool.name, tool.args(text), child.signal);
}

/** @deprecated Deep Assist calls the named lanes. Kept so older imports still resolve. */
export async function runPuterLane(input: {
  lane: PuterLaneKind;
  prompt: string;
  mode?: "fast" | "deep" | "math" | "research" | "task" | "code" | "game";
}): Promise<PuterResult> {
  if (input.lane === "carbon") return runCarbonLane(input.prompt);
  if (input.lane === "argon") return runArgonLane(input.prompt, input.mode || "deep");
  return runFableLane(input.prompt);
}

export function puterConfigured() {
  return Boolean(workerToken() || argonConfigured());
}
