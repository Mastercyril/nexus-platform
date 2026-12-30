// src/lib/nexus-identity.ts
function normalizeCode(code) {
  return String(code || "").toLowerCase().replace(/^nx-/, "").replace(/[^a-f0-9]/g, "");
}
function isUnguessableCode(code) {
  return /^[a-f0-9]{32}$/.test(normalizeCode(code));
}
function isSecret(secret) {
  return /^[a-f0-9]{64}$/i.test(String(secret || "").trim());
}

// src/lib/private-store.ts
import { createHash, timingSafeEqual } from "node:crypto";
function hashSecret(secret) {
  return createHash("sha256").update(String(secret)).digest("hex");
}
function secretMatches(secret, hash) {
  const got = Buffer.from(hashSecret(secret), "utf8");
  const want = Buffer.from(String(hash || ""), "utf8");
  if (got.length === 0 || got.length !== want.length) return false;
  return timingSafeEqual(got, want);
}
function recordPath(code) {
  return `nexus-private/${normalizeCode(code)}/record.json`;
}
function emptyRecord(secret) {
  return {
    version: 23,
    secretHash: hashSecret(secret),
    facts: [],
    entries: [],
    episodes: [],
    evolve: [],
    qlinkNotes: [],
    qlinkUsage: { day: "", count: 0 },
    updatedAt: Date.now()
  };
}
function decideAccess(code, secret, record) {
  if (!isUnguessableCode(code) || !isSecret(secret)) return { status: 401, allow: false, create: false };
  if (!record) return { status: 200, allow: true, create: true };
  if (!record.secretHash || !secretMatches(secret, record.secretHash)) return { status: 401, allow: false, create: false };
  return { status: 200, allow: true, create: false };
}
async function loadRecord(io, code, secret) {
  const path = recordPath(code);
  const existing = isUnguessableCode(code) ? await io.get(path) : null;
  const decision = decideAccess(code, secret, existing);
  if (!decision.allow) return { status: decision.status, record: null, create: false };
  if (decision.create) return { status: 200, record: emptyRecord(secret), create: true };
  return { status: 200, record: existing, create: false };
}
async function saveRecord(io, code, record) {
  record.updatedAt = Date.now();
  await io.put(recordPath(code), record);
}
function isStoreUnavailable(err) {
  return err instanceof Error && err.name === "StoreUnavailable";
}
function stripSecrets(record) {
  const { secretHash: _hash, qlinkNotes: _notes, ...rest } = record;
  return rest;
}

// src/lib/memory-api.ts
function asStrings(value, max, each) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item || "").slice(0, each)).filter(Boolean).slice(-max);
}
async function handlePrivateRecord(method, code, secret, body, io, kind) {
  if (!isUnguessableCode(code)) return { status: 401, body: { ok: false } };
  let loaded;
  try {
    loaded = await loadRecord(io, code, secret);
  } catch (err) {
    if (isStoreUnavailable(err)) return { status: 503, body: { ok: false, error: "memory storage unavailable", reason: String(err.message).slice(0, 80) } };
    throw err;
  }
  if (!loaded.record) return { status: loaded.status, body: { ok: false } };
  const record = loaded.record;
  if (method === "GET") {
    if (kind === "evolve") {
      return { status: 200, body: { ok: true, entries: record.evolve || [] } };
    }
    if (kind === "qlink") return { status: 401, body: { ok: false } };
    return {
      status: 200,
      body: {
        ok: true,
        empty: loaded.create,
        data: stripSecrets(record)
      }
    };
  }
  if (method !== "POST") return { status: 405, body: { ok: false } };
  applyAction(record, body, kind);
  try {
    await saveRecord(io, code, record);
  } catch (err) {
    if (isStoreUnavailable(err)) return { status: 503, body: { ok: false, error: "memory storage unavailable", reason: String(err.message).slice(0, 80) } };
    throw err;
  }
  if (kind === "evolve") return { status: 200, body: { ok: true, saved: true, count: record.evolve.length } };
  if (kind === "qlink") return { status: 200, body: { ok: true, saved: true } };
  return {
    status: 200,
    body: {
      ok: true,
      saved: true,
      counts: {
        facts: record.facts.length,
        entries: record.entries.length,
        episodes: record.episodes.length
      }
    }
  };
}
function applyAction(record, body, kind) {
  const action = body.action || (kind === "evolve" ? "add" : "save");
  if (kind === "qlink" && body.note) {
    const note = String(body.note).slice(0, 240);
    record.qlinkNotes = [...record.qlinkNotes, { ts: Date.now(), note }].slice(-50);
    return;
  }
  if (kind === "evolve" && body.evolve) {
    record.evolve = [{ ts: Date.now(), ...body.evolve }, ...record.evolve].slice(0, 80);
    return;
  }
  if (action === "add_fact" && body.fact) {
    const line = String(body.fact).trim().slice(0, 2e3);
    if (line) record.facts = [...record.facts.filter((fact) => fact !== line), line].slice(-200);
  } else if (action === "add_entry" && body.entry) {
    record.entries = [
      {
        id: body.entry.id || Math.random().toString(36).slice(2, 10),
        title: String(body.entry.title || "note").slice(0, 120),
        body: String(body.entry.body || "").slice(0, 8e3),
        kind: body.entry.kind || "note",
        ts: body.entry.ts || Date.now()
      },
      ...record.entries
    ].slice(0, 400);
  } else if (action === "add_episode" && body.episode) {
    record.episodes = [{ ts: Date.now(), ...body.episode }, ...record.episodes].slice(0, 200);
  } else if (action === "save" && body.data) {
    if (Array.isArray(body.data.facts)) record.facts = asStrings(body.data.facts, 200, 2e3);
    if (Array.isArray(body.data.entries)) record.entries = body.data.entries.slice(-400);
    if (Array.isArray(body.data.episodes)) record.episodes = body.data.episodes.slice(-200);
  } else if (action === "clear") {
    delete record.threads;
    delete record.policy;
    delete record.factMeta;
    record.evolve = [];
    record.qlinkNotes = [];
    record.facts = [];
    record.entries = [];
    record.episodes = [];
  }
}
function readIdentityHeaders(headers) {
  const code = String(headers["x-nexus-code"] || headers["X-Nexus-Code"] || "");
  const secret = String(headers["x-nexus-secret"] || headers["X-Nexus-Secret"] || "");
  return { code, secret };
}
export {
  handlePrivateRecord,
  readIdentityHeaders
};
