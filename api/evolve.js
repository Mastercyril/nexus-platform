/**
 * /api/evolve — per-user evolve bank. Secret required. No public reads.
 */
import { handlePrivateRecord } from "../src/lib/memory-api.ts";
import { blobStore } from "../src/lib/private-store.ts";

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,X-Nexus-Code,X-Nexus-Secret");
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const code = String(req.headers["x-nexus-code"] || "");
  const secret = String(req.headers["x-nexus-secret"] || "");
  try {
    const result = await handlePrivateRecord(req.method, code, secret, body, blobStore(), "evolve");
    return res.status(result.status).json(result.body);
  } catch {
    return res.status(500).json({ ok: false });
  }
}
