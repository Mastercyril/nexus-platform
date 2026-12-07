/**
 * /api/evolve — continuous learning priors (route weights) stored in Blob.
 * Local analog evolution aligned with qai2-v21/engine/evolve.py
 */
const ENTITIES = ["NEXUS", "ORACLE", "GENESIS", "CODEX", "XOALPHA", "OPUS"];

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

async function loadWeights() {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return Object.fromEntries(ENTITIES.map((e) => [e, 1]));
  try {
    const list = await fetch("https://blob.vercel-storage.com?prefix=nexus-evolve%2Fweights.json&limit=1", {
      headers: { Authorization: `Bearer ${token}`, "x-api-version": "7" },
      signal: AbortSignal.timeout(12000),
    });
    const data = await list.json();
    const url = data?.blobs?.[0]?.url;
    if (!url) return Object.fromEntries(ENTITIES.map((e) => [e, 1]));
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return Object.fromEntries(ENTITIES.map((e) => [e, 1]));
    return await res.json();
  } catch {
    return Object.fromEntries(ENTITIES.map((e) => [e, 1]));
  }
}

async function saveWeights(weights) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return { skipped: true };
  const res = await fetch("https://blob.vercel-storage.com/nexus-evolve/weights.json", {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "x-api-version": "7",
      "x-content-type": "text/plain",
      "x-add-random-suffix": "0",
      "x-allow-overwrite": "true",
      "x-access": "private",
    },
    body: JSON.stringify(weights),
    signal: AbortSignal.timeout(15000),
  });
  return { ok: res.ok };
}

function classifyEntity(text) {
  const t = String(text || "").toLowerCase();
  if (/\b(code|api|function|bug|implement)\b/.test(t)) return "CODEX";
  if (/\b(research|search|find|who|what)\b/.test(t)) return "ORACLE";
  if (/\b(create|build|generate|design|new)\b/.test(t)) return "GENESIS";
  if (/\b(agent|task|plan|multi)\b/.test(t)) return "XOALPHA";
  if (/\b(quantum|qsam|score|encode)\b/.test(t)) return "OPUS";
  return "NEXUS";
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method === "GET") {
    const weights = await loadWeights();
    return res.status(200).json({ ok: true, weights, entities: ENTITIES });
  }
  if (req.method !== "POST") return res.status(405).json({ ok: false });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const entity = (body.entity && ENTITIES.includes(body.entity) ? body.entity : classifyEntity(body.prompt || body.text || ""));
  const weights = await loadWeights();
  for (const e of ENTITIES) if (typeof weights[e] !== "number") weights[e] = 1;
  weights[entity] = Math.round(Math.min(3, (weights[entity] || 1) + 0.05) * 10000) / 10000;
  if (body.kind === "encode") weights.CODEX = Math.round(Math.min(3, weights.CODEX + 0.02) * 10000) / 10000;
  if (body.kind === "train" || body.kind === "evolve") weights.NEXUS = Math.round(Math.min(3, weights.NEXUS + 0.02) * 10000) / 10000;
  const saved = await saveWeights(weights);
  return res.status(200).json({ ok: true, entity, weights, saved, note: "Local analog evolution — not weight training of a large model." });
}
