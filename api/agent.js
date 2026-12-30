/**
 * /api/agent — multi-step task agent on QAI2 (free). Optional web search + memory + timer.
 * Body: { task, personCode?, maxSteps?, deadlineMs?, search? }
 */
const QAI2_BASE = (process.env.QAI2_BASE || process.env.QAI2_API_URL || "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run").replace(/\/$/, "");
const QAI2_MODEL = process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";
const QAI2_DEEP_MODEL = process.env.QAI2_DEEP_MODEL || process.env.QAI2_MODEL || "josephdougherty483/qai2";
function pickModel(deep) { return deep ? QAI2_DEEP_MODEL : QAI2_MODEL; }

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Person-Code");
}

async function qai2(messages, timeoutMs = 45000, model = QAI2_MODEL) {
  const attempts = [
    { url: `${QAI2_BASE}/api/chat`, body: { model, stream: false, messages } },
    { url: `${QAI2_BASE}/v1/chat/completions`, body: { model, stream: false, messages } },
  ];
  let last = "QAI2 did not answer";
  for (const a of attempts) {
    try {
      const res = await fetch(a.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(a.body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { last = data.error?.message || data.error || `HTTP ${res.status}`; continue; }
      const text = data.message?.content || data.choices?.[0]?.message?.content || data.reply || "";
      if (String(text).trim()) return String(text).trim();
      last = "empty";
    } catch (e) { last = e instanceof Error ? e.message : String(e); }
  }
  throw new Error(last);
}

async function webSearch(query) {
  const q = encodeURIComponent(String(query).slice(0, 200));
  try {
    const res = await fetch(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1&skip_disambig=1`, {
      signal: AbortSignal.timeout(12000),
      headers: { "User-Agent": "NexusAgent/21" },
    });
    const data = await res.json();
    const bits = [];
    if (data.AbstractText) bits.push(data.AbstractText);
    for (const t of data.RelatedTopics || []) {
      if (t.Text) bits.push(t.Text);
      if (t.Topics) for (const s of t.Topics) if (s.Text) bits.push(s.Text);
    }
    return bits.slice(0, 8).join("\n").slice(0, 4000) || "No search hits.";
  } catch {
    return "Search unavailable.";
  }
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const task = String(body.task || body.prompt || "").trim();
  if (!task) return res.status(400).json({ ok: false, error: "task required" });

  const deadlineMs = Math.min(120000, Math.max(15000, Number(body.deadlineMs) || 60000));
  const started = Date.now();
  const personCode = String(body.code || body.personCode || req.headers["x-nexus-code"] || "");
  const personSecret = String(body.secret || req.headers["x-nexus-secret"] || "");
  const steps = [];
  let context = "";

  try {
    if (body.search !== false) {
      const needSearch = /\b(search|latest|news|who is|what is|research|web|online|current)\b/i.test(task) || body.search === true;
      if (needSearch) {
        const hits = await webSearch(task);
        steps.push({ step: "search", ok: true, preview: hits.slice(0, 240) });
        context += `\n\nWeb notes:\n${hits}`;
      }
    }

    // Plan
    
  // Foundation RAG (QSAM / QLink / neural) when task looks quantum/domain
  let ragBlock = "";
  try {
    if (/quantum|qsam|qai|qlink|qtoken|neural|escort|qasm|ibm/i.test(String(task||""))) {
      const rr = await fetch(`${origin}/nexus-rag-corpus.json`, { signal: AbortSignal.timeout(15000) });
      const CORPUS = await rr.json();
      const terms = String(task||"").toLowerCase().split(/[^a-z0-9]+/).filter((t)=>t.length>2);
      const ranked = (CORPUS.docs||[]).map((d)=>({d, s: terms.reduce((a,t)=>a+((d.title+d.text).toLowerCase().includes(t)?1:0),0)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s).slice(0,3);
      if (ranked.length) ragBlock = "\n\nFOUNDATION RAG:\n" + ranked.map((x,i)=>`### [${i+1}] ${x.d.title}\n${x.d.text.slice(0,2000)}`).join("\n\n");
    }
  } catch { /* non-fatal */ }
  if (ragBlock) context += ragBlock;

  const planText = await qai2([
      { role: "system", content: "You are NEXUS Agent on QAI2 (house + deep dual path). Break the user task into 2-5 concrete steps. Use FOUNDATION RAG if provided. Reply as a numbered list only." },
      { role: "user", content: task + context },
    ], Math.min(30000, deadlineMs - (Date.now() - started)));
    steps.push({ step: "plan", ok: true, text: planText.slice(0, 2000) });

    // Execute remaining time budget with one synthesis pass
    const remain = deadlineMs - (Date.now() - started);
    if (remain < 8000) {
      return res.status(200).json({ ok: true, engine: "grok-bot-qai2", model: "QAI2", steps, text: planText, timedOut: true });
    }

    const result = await qai2([
      {
        role: "system",
        content:
          "You are Nexus Grok-bot on QAI2 Standalone v21 (13th Chamber LLC). Complete the user's task end to end. " +
          "If building software or an AI system, deliver concrete files/structure and next run steps. " +
          "Use Markdown. Be direct. You run on josephdougherty483/qai2 — free path, no paid gateway.",
      },
      { role: "user", content: `Task:\n${task}\n\nPlan:\n${planText}\n${context}\n\nProduce the final deliverable now.` },
    ], Math.min(50000, remain - 2000));

    steps.push({ step: "execute", ok: true, preview: result.slice(0, 200) });

    // Optional memory write-back
    if (/^[a-f0-9]{32}$/i.test(personCode) && /^[a-f0-9]{64}$/i.test(personSecret) && (process.env.BLOB_READ_WRITE_TOKEN || (process.env.SUPABASE_URL && process.env.NEXUS_MEMORY_TOKEN && (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY)))) {
      try {
        const origin = `https://${req.headers.host}`;
        await fetch(`${origin}/api/memory`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Nexus-Code": personCode, "X-Nexus-Secret": personSecret },
          body: JSON.stringify({
            action: "add_episode",
            episode: { kind: "agent", task: task.slice(0, 400), summary: result.slice(0, 800) },
          }),
          signal: AbortSignal.timeout(8000),
        });
      } catch { /* non-fatal */ }
    }

    return res.status(200).json({
      ok: true,
      engine: "grok-bot-qai2",
      model: "QAI2",
      steps,
      text: result,
      elapsedMs: Date.now() - started,
    });
  } catch (e) {
    return res.status(500).json({
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      steps,
      elapsedMs: Date.now() - started,
    });
  }
}
