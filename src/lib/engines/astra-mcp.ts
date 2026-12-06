/**
 * Astra 6.2 MCP bridge (Puter worker).
 * Primary supreme model for QAI SUPREME MORE.
 * Hard isolation: only imported by the astra / supreme path.
 * Token is server-only; never returned to the browser.
 */

export type AstraResult = {
  text: string;
  engine: "astra-6.2";
  model: string;
  conversation_id?: string;
};

const DEFAULT_MCP =
  "https://preview-119f5a68-f36d-4d74-8f8f-8d6cd4ff4523.puter.site/__workers/mcp/";

function astraMcpUrl() {
  return (process.env.ASTRA_MCP_URL || DEFAULT_MCP).replace(/\/$/, "") + "/";
}

function astraToken() {
  return (
    process.env.ASTRA_MCP_TOKEN ||
    process.env.ASTRA_TOKEN ||
    process.env.ASTRA_BEARER ||
    process.env.PUTER_ASTRA_TOKEN ||
    ""
  ).trim();
}

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) : s;
}

export function astraConfigured() {
  return Boolean(astraToken());
}

/** JSON-RPC tools/call against the Astra MCP worker. */
export async function runAstra(input: {
  prompt: string;
  system?: string;
  conversation_id?: string;
  reasoning_effort?: "low" | "medium" | "high" | "xhigh" | "max";
}): Promise<AstraResult> {
  const token = astraToken();
  if (!token) throw new Error("Astra MCP token is not configured (ASTRA_MCP_TOKEN)");

  const url = astraMcpUrl();
  const body = {
    jsonrpc: "2.0",
    id: Date.now() % 1_000_000,
    method: "tools/call",
    params: {
      name: "astra_chat",
      arguments: {
        prompt: clip(input.prompt, 28000),
        system: input.system || undefined,
        conversation_id: input.conversation_id || undefined,
        model: "gpt-6.2-astra",
        reasoning_effort: input.reasoning_effort || "high",
      },
    },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: number };
    result?: {
      content?: { type?: string; text?: string }[];
      isError?: boolean;
      structuredContent?: { conversation_id?: string; text?: string };
    };
  };

  if (!res.ok) {
    const msg = data.error?.message || `Astra MCP HTTP ${res.status}`;
    throw new Error(msg);
  }
  if (data.error?.message) throw new Error(data.error.message);

  const parts = data.result?.content || [];
  let text = parts
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("\n")
    .trim();

  // Some MCP bridges put the answer in structuredContent
  if (!text && data.result?.structuredContent?.text) {
    text = String(data.result.structuredContent.text).trim();
  }

  if (!text) throw new Error("Astra returned an empty reply");
  if (data.result?.isError) throw new Error(clip(text, 280));

  const conversation_id =
    data.result?.structuredContent?.conversation_id || undefined;

  return {
    text,
    engine: "astra-6.2",
    model: "gpt-6.2-astra",
    conversation_id,
  };
}
