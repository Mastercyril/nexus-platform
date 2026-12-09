/**
 * Puter / Argon secondary engines.
 * HARD ISOLATION: this module is only imported by deep / deep-assist / worker lanes.
 * House (QAI2 flagship) never imports or calls this file. Puter quota outages
 * must not affect QAI2 — callers catch failures and fall back to the house path.
 */

export type PuterLaneKind = "fable" | "carbon" | "argon";

export type PuterResult = {
  text: string;
  engine: "puter-argon" | "puter-fable" | "puter-genesis";
  model: string;
  tool?: string;
};

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) : s;
}

function puterToken() {
  return (process.env.PUTER_API_TOKEN || process.env.PUTER_TOKEN || "").trim();
}

function argonMcpUrl() {
  const key = (process.env.ARGON_MCP_KEY || "").trim();
  const base = (process.env.ARGON_MCP_URL || "https://argon-mcp-live.puter.work/mcp").replace(/\/$/, "");
  if (key && !base.includes("key=")) return `${base}?key=${encodeURIComponent(key)}`;
  return base.includes("key=") ? base : "";
}

function isQuotaError(msg: string) {
  return /quota|rate.?limit|usage|billing|payment|402|429|insufficient|out of (credits|usage)/i.test(msg);
}

/** MCP JSON-RPC against Argon (Gemini 4 Argon offload). Never touches QAI2 hosts. */
async function argonTool(name: string, args: Record<string, unknown>): Promise<PuterResult> {
  const url = argonMcpUrl();
  if (!url) throw new Error("Argon MCP is not configured");

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now() % 1_000_000,
      method: "tools/call",
      params: { name, arguments: args },
    }),
    signal: AbortSignal.timeout(75_000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: number };
    result?: {
      content?: { type?: string; text?: string }[];
      isError?: boolean;
    };
  };

  if (!res.ok) {
    const msg = data.error?.message || `Argon HTTP ${res.status}`;
    if (isQuotaError(msg) || res.status === 402 || res.status === 429) {
      throw new Error(`Puter/Argon usage exhausted: ${msg}`);
    }
    throw new Error(msg);
  }
  if (data.error?.message) {
    const msg = data.error.message;
    if (isQuotaError(msg)) throw new Error(`Puter/Argon usage exhausted: ${msg}`);
    throw new Error(msg);
  }

  const parts = data.result?.content || [];
  const text = parts
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("\n")
    .trim();
  if (!text) throw new Error("Argon returned an empty reply");
  if (data.result?.isError) throw new Error(clip(text, 220));

  return { text, engine: "puter-argon", model: "deep-research", tool: name };
}

/** Optional Puter site proxy for Fable / Genesis workers (calm-tree, argon site). */
async function puterSiteChat(site: string, prompt: string, label: "puter-fable" | "puter-genesis"): Promise<PuterResult> {
  const token = puterToken();
  // Puter apps are browser-first; when we only have a token, use drivers API if available.
  // Failure is expected — caller falls back to QAI2. Never call QAI2 from here.
  if (!token) throw new Error("Puter token is not set");

  const attempts: { url: string; body: unknown }[] = [
    {
      url: "https://api.puter.com/drivers/call",
      body: {
        interface: "puter-chat-completion",
        method: "complete",
        args: {
          messages: [{ role: "user", content: clip(prompt, 12000) }],
          model: label === "puter-fable" ? "deep-assist" : "gemini-2.5-flash",
        },
      },
    },
  ];

  let last = "Puter worker did not answer";
  for (const attempt of attempts) {
    try {
      const res = await fetch(attempt.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          Origin: site || "https://argon.puter.site",
        },
        body: JSON.stringify(attempt.body),
        signal: AbortSignal.timeout(60_000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: { message?: string };
        result?: { message?: { content?: string }; text?: string };
      };
      if (!res.ok || data.success === false) {
        last = data.error?.message || `Puter HTTP ${res.status}`;
        if (isQuotaError(last) || res.status === 402 || res.status === 429) {
          throw new Error(`Puter usage exhausted: ${last}`);
        }
        continue;
      }
      const text =
        (typeof data.result?.message?.content === "string" && data.result.message.content) ||
        (typeof data.result?.text === "string" && data.result.text) ||
        "";
      if (text.trim()) return { text: text.trim(), engine: label, model: label === "puter-fable" ? "deep-assist" : "chamber" };
      last = "Empty Puter reply";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (isQuotaError(msg)) throw e;
      last = msg;
    }
  }
  throw new Error(last);
}

/**
 * Run a secondary Puter/Argon lane. Throws on failure so the chamber can fall back to QAI2.
 * Does not call QAI2 or Gemini house paths.
 */
export async function runPuterLane(input: {
  lane: PuterLaneKind;
  prompt: string;
  mode?: "fast" | "deep" | "math" | "research" | "task" | "code" | "game";
}): Promise<PuterResult> {
  const prompt = clip(input.prompt, 14000);
  const mode = input.mode || "deep";

  if (input.lane === "argon" || mode === "research" || mode === "deep") {
    if (mode === "research") {
      return argonTool("argon_research", { query: prompt, depth: "standard" });
    }
    if (mode === "code" || mode === "game") {
      return argonTool("argon_code", { task: prompt });
    }
    return argonTool("argon_reason", { problem: prompt });
  }

  if (input.lane === "carbon" || mode === "math") {
    return argonTool("argon_reason", { problem: prompt, style: "math-steps" });
  }

  // fable — workers, site build, game assist
  if (mode === "game" || mode === "code") {
    try {
      return await argonTool("argon_code", { task: prompt });
    } catch {
      return puterSiteChat(process.env.PUTER_FABLE_SITE || "https://calm-tree-4407.puter.site", prompt, "puter-fable");
    }
  }

  try {
    return await argonTool("argon_delegate", { task: prompt });
  } catch {
    return puterSiteChat(process.env.PUTER_FABLE_SITE || "https://calm-tree-4407.puter.site", prompt, "puter-fable");
  }
}

export function puterConfigured() {
  return Boolean(argonMcpUrl() || puterToken());
}
