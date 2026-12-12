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
var StoreUnavailable = class extends Error {
  constructor(message) {
    super(message);
    this.name = "StoreUnavailable";
  }
};
function isStoreUnavailable(err) {
  return err instanceof Error && err.name === "StoreUnavailable";
}
var sdkOverride = null;
function useBlobSdk(sdk2) {
  sdkOverride = sdk2;
}
async function sdk() {
  if (sdkOverride) return sdkOverride;
  if (!blobToken()) throw new StoreUnavailable("no storage token");
  return await import("@vercel/blob");
}
function reason(err, what) {
  const name = err instanceof Error ? err.constructor.name : "Error";
  const msg = err instanceof Error ? err.message : "";
  const code = msg.replace(/^Vercel Blob:\s*/i, "").replace(/[^a-zA-Z0-9 _.,:()-]/g, "").slice(0, 70);
  return new StoreUnavailable(`${what} (${name}${code ? ": " + code : ""})`);
}
async function blobGetRaw(pathname) {
  const blob = await sdk();
  let result;
  try {
    result = await blob.get(pathname, { access: "private", token: blobToken() || void 0, useCache: false });
  } catch (err) {
    if (err instanceof Error && err.constructor.name === "BlobNotFoundError") return null;
    throw reason(err, "storage read failed");
  }
  if (!result || result.statusCode === 404 || !result.stream) return null;
  try {
    const text = await new Response(result.stream).text();
    return JSON.parse(text);
  } catch {
    throw new StoreUnavailable("stored record is unreadable");
  }
}
async function blobPutRaw(pathname, record) {
  const blob = await sdk();
  try {
    await blob.put(pathname, JSON.stringify(record), {
      access: "private",
      token: blobToken() || void 0,
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true
    });
  } catch (err) {
    throw reason(err, "storage refused the write");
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
  stripSecrets,
  useBlobSdk
};
