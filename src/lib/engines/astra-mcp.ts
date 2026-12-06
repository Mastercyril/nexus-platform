import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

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

  // The SDK negotiates MCP, carries session/protocol headers, and accepts
  // either application/json or text/event-stream without assuming one format.
  const signal = AbortSignal.timeout(120_000);
  const client = new Client({ name: "nexus-astra", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(astraMcpUrl()), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: (url, init) => fetch(url, {
      ...init,
      signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
    }),
    reconnectionOptions: {
      maxRetries: 0,
      initialReconnectionDelay: 1000,
      maxReconnectionDelay: 1000,
      reconnectionDelayGrowFactor: 1,
    },
  });
  let result;
  try {
    await client.connect(transport, { signal, timeout: 120_000 });
    result = await client.callTool({
      name: "astra_chat",
      arguments: {
        prompt: clip(input.prompt, 28000),
        ...(input.system ? { system: input.system } : {}),
        ...(input.conversation_id ? { conversation_id: input.conversation_id } : {}),
        model: "gpt-6.2-astra",
        reasoning_effort: input.reasoning_effort || "high",
      },
    }, undefined, { signal, timeout: 120_000 });
  } finally {
    // Close local streams even when authentication, initialization or a tool fails.
    await client.close();
  }
  const data = { result: result as {
    content?: { type?: string; text?: string }[];
    isError?: boolean;
    structuredContent?: { conversation_id?: string; text?: string };
  } };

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
