/**
 * /api/memory — private per-user record. Secret required. No public reads.
 */
import { handlePrivateRecord } from "./_lib/memory-api.mjs";
import { blobStore } from "./_lib/private-store.mjs";
import { writeMemoryPage } from "./_lib/wp-memory.mjs";
import { handleAppSync } from "./_lib/app-sync.mjs";

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Nexus-Code,X-Nexus-Secret,X-Nexus-Key,X-Nexus-Owner-Key");
}

function header(req, name) {
  return String(req.headers[name] || "");
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  const op = typeof req.query?.op === "string" ? req.query.op : new URL(req.url || "/", "http://localhost").searchParams.get("op") || "";
  if (op === "sync") {
    try {
      const result = await handleAppSync(req, blobStore());
      return res.status(result.status).json(result.body);
    } catch {
      return res.status(500).json({ ok: false });
    }
  }
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const code = header(req, "x-nexus-code");
  const secret = header(req, "x-nexus-secret");
  try {
    const result = await handlePrivateRecord(req.method, code, secret, body, blobStore(), "memory");
    if (result.status === 200 && req.method === "POST" && result.body.saved) {
      const facts = Array.isArray(body.data?.facts) ? body.data.facts : body.fact ? [body.fact] : [];
      const text = facts.map((line) => `- ${line}`).join("\n");
      if (text) await writeMemoryPage(code, text).catch(() => undefined);
    }
    return res.status(result.status).json(result.body);
  } catch {
    return res.status(500).json({ ok: false });
  }
}
