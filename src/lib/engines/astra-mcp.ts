/**
 * Astra step for Deep Assist.
 * ASTRA_MCP_URL defaults to the chamber worker. ASTRA_MCP_TOKEN is optional.
 * User-facing copy never names the host.
 */

export type AstraResult = {
  text: string;
  engine: "astra-mcp";
  model: string;
  conversation_id?: string;
};

const DEFAULT_URL = "https://cyril.puter.site/__workers/mcp";

export function astraConfigured() {
  return Boolean((process.env.ASTRA_MCP_URL || DEFAULT_URL).trim());
}

function endpoint() {
  return (process.env.ASTRA_MCP_URL || DEFAULT_URL).trim().replace(/\/$/, "");
}

function token() {
  return (process.env.ASTRA_MCP_TOKEN || process.env.ASTRA_TOKEN || process.env.ASTRA_BEARER || "").trim();
}

function headers() {
  const h: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  const secret = token();
  if (secret) {
    h.Authorization = `Bearer ${secret}`;
    h["x-api-key"] = secret;
  }
  return h;
}

async function readBody(res: Response) {
  const raw = await res.text();
  const dataLines = raw
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .filter((line) => line && line !== "[DONE]");
  const payload = dataLines.length ? dataLines[dataLines.length - 1] : raw;
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    return { text: payload };
  }
}

function textOf(data: unknown): string {
  const d = data as {
    result?: { content?: { text?: string }[]; isError?: boolean };
    error?: { message?: string };
    text?: string;
    reply?: string;
  };
  const parts = d?.result?.content || [];
  const joined = parts
    .map((p) => (typeof p?.text === "string" ? p.text : ""))
    .join("\n")
    .trim();
  if (joined && !d?.result?.isError) return joined;
  if (typeof d?.text === "string" && d.text.trim()) return d.text.trim();
  if (typeof d?.reply === "string" && d.reply.trim()) return d.reply.trim();
  return "";
}

async function rpc(method: string, params: unknown, signal?: AbortSignal) {
  const res = await fetch(endpoint(), {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal,
  });
  const data = await readBody(res);
  if (!res.ok) {
    const message = (data as { error?: { message?: string } })?.error?.message || `Astra HTTP ${res.status}`;
    throw new Error(message);
  }
  return data;
}

function toolNames(data: unknown) {
  const tools = (data as { result?: { tools?: { name?: string }[] } })?.result?.tools || [];
  return tools.map((t) => String(t?.name || "")).filter(Boolean);
}

export async function runAstra(input: {
  prompt: string;
  system?: string;
  conversation_id?: string;
  reasoning_effort?: string;
  signal?: AbortSignal;
}): Promise<AstraResult> {
  const prompt = [input.system, input.prompt].filter(Boolean).join("\n\n").slice(0, 12000);
  let names: string[] = [];
  try {
    await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "nexus", version: "21" } }, input.signal);
    names = toolNames(await rpc("tools/list", {}, input.signal));
  } catch {
    names = [];
  }
  const preferred = names.filter((n) => /chat|ask|complete|message|reason|delegate/i.test(n));
  const tryNames = [...preferred, ...names.filter((n) => !preferred.includes(n)), "chat", "ask", "complete"].filter(
    (n, i, all) => n && all.indexOf(n) === i,
  );
  let last = "Astra did not answer";
  for (const name of tryNames.slice(0, 4)) {
    if (input.signal?.aborted) break;
    try {
      const data = await rpc(
        "tools/call",
        {
          name,
          arguments: {
            prompt,
            message: prompt,
            text: prompt,
            query: prompt,
            conversation_id: input.conversation_id,
          },
        },
        input.signal,
      );
      const text = textOf(data);
      if (text) return { text, engine: "astra-mcp", model: name };
      last = "Empty Astra reply";
    } catch (e) {
      last = e instanceof Error ? e.message : "Astra did not answer";
    }
  }
  throw new Error(last.slice(0, 180));
}
