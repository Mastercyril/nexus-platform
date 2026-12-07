/**
 * /api/mcp — Nexus custom MCP (JSON-RPC) so external agents (Puter, Grok-style bots, you) can hook in.
 * Tools: nexus_chat, nexus_agent, nexus_memory_*, nexus_search, nexus_evolve, quantum_*, tasks_*, list_models
 */
const QAI2_BASE = (process.env.QAI2_BASE || process.env.QAI2_API_URL || "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run").replace(/\/$/, "");
const QAI2_MODEL = process.env.QAI2_MODEL || "josephdougherty483/qai2";

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
}

const TOOLS = [
  { name: "nexus_chat", description: "Chat with QAI2 v21 foundation model.", inputSchema: { type: "object", properties: { prompt: { type: "string" }, system: { type: "string" } }, required: ["prompt"] } },
  { name: "nexus_agent", description: "Multi-step Grok-bot style agent on QAI2 with optional web search and timer.", inputSchema: { type: "object", properties: { task: { type: "string" }, search: { type: "boolean" }, maxSteps: { type: "number" }, personCode: { type: "string" } }, required: ["task"] } },
  { name: "nexus_memory_get", description: "Recall long-term memory for a person code / slot.", inputSchema: { type: "object", properties: { personCode: { type: "string" }, slot: { type: "number" } } } },
  { name: "nexus_memory_add", description: "Add a fact to long-term memory.", inputSchema: { type: "object", properties: { personCode: { type: "string" }, fact: { type: "string" } }, required: ["fact"] } },
  { name: "nexus_search", description: "Lightweight web search.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "nexus_evolve", description: "Run evolve step: record episode and bump route priors.", inputSchema: { type: "object", properties: { entity: { type: "string" }, prompt: { type: "string" } } } },
  { name: "quantum_backends", description: "List IBM Quantum backends for the configured instance.", inputSchema: { type: "object", properties: { apiKey: { type: "string" }, crn: { type: "string" } } } },
  { name: "quantum_submit", description: "Submit OpenQASM circuit to IBM Quantum (Sampler/Estimator).", inputSchema: { type: "object", properties: { apiKey: { type: "string" }, crn: { type: "string" }, qasm: { type: "string" }, backend: { type: "string" }, programId: { type: "string" }, shots: { type: "number" }, observable: { type: "string" } }, required: ["qasm"] } },
  { name: "quantum_job", description: "Get IBM Quantum job status or result.", inputSchema: { type: "object", properties: { apiKey: { type: "string" }, crn: { type: "string" }, jobId: { type: "string" }, mode: { type: "string" } }, required: ["jobId"] } },
  { name: "tasks_list", description: "List scheduled NEXUS Grok-bot agents.", inputSchema: { type: "object", properties: { personCode: { type: "string" } } } },
  { name: "tasks_create", description: "Create a scheduled agent (once/hourly/daily/monthly/yearly).", inputSchema: { type: "object", properties: { task: { type: "string" }, schedule: { type: "string" }, connectors: { type: "string" }, personCode: { type: "string" } }, required: ["task"] } },
  { name: "tasks_run", description: "Run due scheduled agents now (cron).", inputSchema: { type: "object", properties: { id: { type: "string" }, secret: { type: "string" } } } },
  { name: "rag_search", description: "Search NEXUS foundation RAG (QSAM, QLink, Q-Token, neural, quantum evidence).", inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "number" } }, required: ["query"] } },
  { name: "rag_context", description: "Build prompt context from foundation RAG for QAI2.", inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "number" } }, required: ["query"] } },
  { name: "list_models", description: "List Nexus models.", inputSchema: { type: "object", properties: {} } },
];

async function qai2Chat(prompt, system) {
  const messages = [
    { role: "system", content: system || "You are QAI2 v21 for Quantum Nexus / 13th Chamber LLC." },
    { role: "user", content: String(prompt).slice(0, 28000) },
  ];
  for (const url of [`${QAI2_BASE}/api/chat`, `${QAI2_BASE}/v1/chat/completions`]) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: QAI2_MODEL, stream: false, messages }),
      signal: AbortSignal.timeout(45000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) continue;
    const text = data.message?.content || data.choices?.[0]?.message?.content || data.reply || "";
    if (String(text).trim()) return String(text).trim();
  }
  throw new Error("QAI2 did not answer");
}


let _corpusCache = null;
async function loadCorpus(origin) {
  if (_corpusCache) return _corpusCache;
  const res = await fetch(`${origin}/nexus-rag-corpus.json`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`corpus ${res.status}`);
  _corpusCache = await res.json();
  return _corpusCache;
}
function ragTokens(q) {
  return String(q || "").toLowerCase().split(/[^a-z0-9_./+-]+/).filter((t) => t.length > 2);
}
function ragScore(doc, terms) {
  const hay = (doc.title + "\n" + doc.text + "\n" + (doc.tags || []).join(" ")).toLowerCase();
  let s = 0;
  for (const t of terms) {
    if (!hay.includes(t)) continue;
    let idx = 0, c = 0;
    while ((idx = hay.indexOf(t, idx)) !== -1) { c++; idx += t.length; if (c > 12) break; }
    s += c;
    if (doc.title.toLowerCase().includes(t)) s += 5;
  }
  return s;
}
async function foundationRag(origin, op, query, limit = 6) {
  const CORPUS = await loadCorpus(origin);
  const docs = CORPUS.docs || [];
  if (op === "list") {
    return { ok: true, count: CORPUS.count, docs: docs.map((d) => ({ id: d.id, title: d.title, source: d.source })) };
  }
  const terms = ragTokens(query);
  const ranked = docs.map((d) => ({ doc: d, score: ragScore(d, terms) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
  if (op === "context") {
    const blocks = ranked.map((h, i) => `### [${i + 1}] ${h.doc.title}\n${h.doc.text.slice(0, 2500)}`);
    return { ok: true, query, hits: ranked.length, context: blocks.join("\n\n"), citations: ranked.map((h) => ({ id: h.doc.id, title: h.doc.title, score: h.score })) };
  }
  return {
    ok: true,
    query,
    hits: ranked.map(({ doc, score }) => ({ id: doc.id, title: doc.title, score, excerpt: doc.text.slice(0, 500), source: doc.source })),
  };
}


async function callTool(name, args, req) {
  const host = req.headers.host;
  const origin = `https://${host}`;
  if (name === "list_models") {
    return {
      models: [
        QAI2_MODEL || "josephdougherty483/qai2",
        process.env.QAI2_DEEP_MODEL || "josephdougherty483/qai2-qtransform",
        "nexus-agent",
        "nexus-memory",
        "gemini-fallback",
      ],
      house: process.env.QAI2_MODEL || "josephdougherty483/qai2",
      deep: process.env.QAI2_DEEP_MODEL || "josephdougherty483/qai2-qtransform",
    };
  }
  if (name === "nexus_chat") {
    const text = await qai2Chat(args.prompt, args.system);
    return { text, model: QAI2_MODEL };
  }
  if (name === "nexus_agent") {
    const res = await fetch(`${origin}/api/agent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(120000),
    });
    return await res.json();
  }
  if (name === "nexus_memory_get") {
    const qs = new URLSearchParams();
    if (args.personCode) qs.set("personCode", args.personCode);
    if (args.slot) qs.set("slot", String(args.slot));
    const res = await fetch(`${origin}/api/memory?${qs}`, { signal: AbortSignal.timeout(20000) });
    return await res.json();
  }
  if (name === "nexus_memory_add") {
    const res = await fetch(`${origin}/api/memory`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ personCode: args.personCode, action: "add_fact", fact: args.fact }),
      signal: AbortSignal.timeout(20000),
    });
    return await res.json();
  }
  if (name === "nexus_search") {
    const q = encodeURIComponent(String(args.query).slice(0, 200));
    const res = await fetch(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1&skip_disambig=1`, {
      signal: AbortSignal.timeout(12000),
      headers: { "User-Agent": "NexusMCP/21" },
    });
    const data = await res.json();
    const bits = [];
    if (data.AbstractText) bits.push(data.AbstractText);
    for (const t of data.RelatedTopics || []) if (t.Text) bits.push(t.Text);
    return { query: args.query, results: bits.slice(0, 10) };
  }
  if (name === "nexus_evolve") {
    const res = await fetch(`${origin}/api/evolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(15000),
    });
    return await res.json();
  }

  if (name === "quantum_backends" || name === "quantum_submit" || name === "quantum_job") {
    const op = name === "quantum_backends" ? "backends" : name === "quantum_submit" ? "submit" : (args.mode === "result" ? "result" : "status");
    const res = await fetch(`${origin}/api/quantum`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op, ...args }),
      signal: AbortSignal.timeout(60000),
    });
    return await res.json();
  }
  if (name === "tasks_list" || name === "tasks_create" || name === "tasks_run") {
    const op = name === "tasks_list" ? "list" : name === "tasks_create" ? "create" : "run";
    const res = await fetch(`${origin}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op, ...args }),
      signal: AbortSignal.timeout(120000),
    });
    return await res.json();
  }
  if (name === "rag_search" || name === "rag_context") {
    const op = name === "rag_search" ? "search" : "context";
    const res = await fetch(`${origin}/api/rag`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op, query: args.query, limit: args.limit || 6 }),
      signal: AbortSignal.timeout(30000),
    });
    return await res.json();
  }
  throw new Error(`Unknown tool: ${name}`);
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method === "GET") {
    return res.status(200).json({
      ok: true,
      name: "nexus-mcp",
      version: "21.4.1",
      hint: "POST JSON-RPC tools/list or tools/call",
      tools: TOOLS.map((t) => t.name),
    });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "POST JSON-RPC" });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const id = body.id ?? 1;

  try {
    if (body.method === "tools/list" || body.method === "list_tools") {
      return res.status(200).json({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    }
    if (body.method === "tools/call" || body.method === "call_tool") {
      const name = body.params?.name;
      const args = body.params?.arguments || {};
      const result = await callTool(name, args, req);
      return res.status(200).json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: typeof result === "string" ? result : JSON.stringify(result, null, 2) }],
          structuredContent: result,
        },
      });
    }
    if (body.method === "initialize") {
      return res.status(200).json({
        jsonrpc: "2.0",
        id,
        result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "nexus-mcp", version: "21.4.1" } },
      });
    }
    return res.status(200).json({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${body.method}` } });
  } catch (e) {
    return res.status(200).json({
      jsonrpc: "2.0",
      id,
      error: { code: -32000, message: e instanceof Error ? e.message : String(e) },
    });
  }
}
