/**
 * /api/memory — private per-user record. Secret required. No public reads.
 */
import { handlePrivateRecord } from "../src/lib/memory-api.ts";
import { blobStore } from "../src/lib/private-store.ts";
import { writeMemoryPage } from "../src/lib/engines/wp-memory.ts";

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,X-Nexus-Code,X-Nexus-Secret");
}

function header(req, name) {
  return String(req.headers[name] || "");
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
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
