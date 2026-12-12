// src/lib/private-store.ts
import { createHash, timingSafeEqual } from "node:crypto";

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
function blobWriteHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    "x-api-version": "7",
    "x-content-type": "application/json",
    "x-add-random-suffix": "0",
    "x-allow-overwrite": "true",
    "x-access": "private"
  };
}
function decideAccess(code, secret, record) {
  if (!isUnguessableCode(code) || !isSecret(secret)) return { status: 401, allow: false, create: false };
  if (!record) return { status: 200, allow: true, create: true };
  if (!record.secretHash || !secretMatches(secret, record.secretHash)) return { status: 401, allow: false, create: false };
  return { status: 200, allow: true, create: false };
}
function memoryMap() {
  const dump = /* @__PURE__ */ new Map();
  return {
    dump,
    async get(path) {
      const row = dump.get(path);
      return row ? structuredClone(row) : null;
    },
    async put(path, record) {
      dump.set(path, structuredClone(record));
    }
  };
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
function blobToken() {
  return (process.env.BLOB_READ_WRITE_TOKEN || "").trim();
}
async function blobGetRaw(pathname) {
  const token = blobToken();
  if (!token) throw new StoreUnavailable("no storage token");
  const list = await fetch(`https://blob.vercel-storage.com?prefix=${encodeURIComponent(pathname)}&limit=5`, {
    headers: { Authorization: `Bearer ${token}`, "x-api-version": "7" },
    signal: AbortSignal.timeout(15e3)
  });
  if (!list.ok) throw new StoreUnavailable(`storage list failed (${list.status})`);
  const data = await list.json();
  const blobs = data.blobs || [];
  if (!blobs.length || !blobs[0].url) return null;
  blobs.sort((a, b) => String(b.uploadedAt || "").localeCompare(String(a.uploadedAt || "")));
  const res = await fetch(blobs[0].url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12e3)
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new StoreUnavailable(`storage read failed (${res.status})`);
  try {
    return await res.json();
  } catch {
    throw new StoreUnavailable("stored record is unreadable");
  }
}
var StoreUnavailable = class extends Error {
  constructor(message) {
    super(message);
    this.name = "StoreUnavailable";
  }
};
function isStoreUnavailable(err) {
  return err instanceof Error && err.name === "StoreUnavailable";
}
async function blobPutRaw(pathname, record) {
  const token = blobToken();
  if (!token) throw new StoreUnavailable("no storage token");
  const res = await fetch(`https://blob.vercel-storage.com/${pathname}`, {
    method: "PUT",
    headers: blobWriteHeaders(token),
    body: JSON.stringify(record),
    signal: AbortSignal.timeout(2e4)
  });
  if (!res.ok) {
    let code = "";
    try {
      const body = await res.json();
      code = String(body?.error?.code || "").replace(/[^a-z0-9_]/gi, "").slice(0, 40);
    } catch {
    }
    throw new StoreUnavailable(`storage refused the write (${res.status}${code ? " " + code : ""})`);
  }
}
function blobStore() {
  return {
    get: (path) => blobGetRaw(path),
    put: (path, record) => blobPutRaw(path, record)
  };
}
function stripSecrets(record) {
  const { secretHash: _hash, qlinkNotes: _notes, ...rest } = record;
  return rest;
}
export {
  StoreUnavailable,
  blobStore,
  blobWriteHeaders,
  decideAccess,
  emptyRecord,
  hashSecret,
  isStoreUnavailable,
  loadRecord,
  memoryMap,
  recordPath,
  saveRecord,
  secretMatches,
  stripSecrets
};
