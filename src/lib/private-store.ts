/**
 * Server-only private records. Blob objects are access:private.
 * Every read and write checks the caller's secret against the stored hash.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { isSecret, isUnguessableCode, normalizeCode } from "./nexus-identity.ts";

export type QLinkUsage = { day: string; count: number };

export type PrivateRecord = {
  version: 23;
  secretHash: string;
  facts: string[];
  entries: unknown[];
  episodes: unknown[];
  evolve: unknown[];
  qlinkNotes: { ts: number; note: string }[];
  qlinkUsage: QLinkUsage;
  updatedAt: number;
};

export type StoreIO = {
  get(path: string): Promise<PrivateRecord | null>;
  put(path: string, record: PrivateRecord): Promise<void>;
};

export function hashSecret(secret: string): string {
  return createHash("sha256").update(String(secret)).digest("hex");
}

export function secretMatches(secret: string, hash: string): boolean {
  const got = Buffer.from(hashSecret(secret), "utf8");
  const want = Buffer.from(String(hash || ""), "utf8");
  if (got.length === 0 || got.length !== want.length) return false;
  return timingSafeEqual(got, want);
}

export function recordPath(code: string): string {
  return `nexus-private/${normalizeCode(code)}/record.json`;
}

export function emptyRecord(secret: string): PrivateRecord {
  return {
    version: 23,
    secretHash: hashSecret(secret),
    facts: [],
    entries: [],
    episodes: [],
    evolve: [],
    qlinkNotes: [],
    qlinkUsage: { day: "", count: 0 },
    updatedAt: Date.now(),
  };
}

export function blobWriteHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "x-api-version": "7",
    "x-content-type": "application/json",
    "x-add-random-suffix": "0",
    "x-allow-overwrite": "true",
    "x-access": "private",
  };
}

export type AccessDecision = { status: number; allow: boolean; create: boolean };

/** No record contents are returned unless this allows the call. */
export function decideAccess(code: string, secret: string, record: { secretHash?: string } | null): AccessDecision {
  if (!isUnguessableCode(code) || !isSecret(secret)) return { status: 401, allow: false, create: false };
  if (!record) return { status: 200, allow: true, create: true };
  if (!record.secretHash || !secretMatches(secret, record.secretHash)) return { status: 401, allow: false, create: false };
  return { status: 200, allow: true, create: false };
}

export function memoryMap(): StoreIO & { dump: Map<string, PrivateRecord> } {
  const dump = new Map<string, PrivateRecord>();
  return {
    dump,
    async get(path) {
      const row = dump.get(path);
      return row ? structuredClone(row) : null;
    },
    async put(path, record) {
      dump.set(path, structuredClone(record));
    },
  };
}

export async function loadRecord(io: StoreIO, code: string, secret: string): Promise<{ status: number; record: PrivateRecord | null; create: boolean }> {
  const path = recordPath(code);
  const existing = isUnguessableCode(code) ? await io.get(path) : null;
  const decision = decideAccess(code, secret, existing);
  if (!decision.allow) return { status: decision.status, record: null, create: false };
  if (decision.create) return { status: 200, record: emptyRecord(secret), create: true };
  return { status: 200, record: existing, create: false };
}

export async function saveRecord(io: StoreIO, code: string, record: PrivateRecord) {
  record.updatedAt = Date.now();
  await io.put(recordPath(code), record);
}

function blobToken() {
  return (process.env.BLOB_READ_WRITE_TOKEN || "").trim();
}

async function blobGetRaw(pathname: string): Promise<PrivateRecord | null> {
  const token = blobToken();
  if (!token) throw new StoreUnavailable("no storage token");
  const list = await fetch(`https://blob.vercel-storage.com?prefix=${encodeURIComponent(pathname)}&limit=5`, {
    headers: { Authorization: `Bearer ${token}`, "x-api-version": "7" },
    signal: AbortSignal.timeout(15000),
  });
  if (!list.ok) throw new StoreUnavailable(`storage list failed (${list.status})`);
  const data = (await list.json()) as { blobs?: { url?: string; uploadedAt?: string }[] };
  const blobs = data.blobs || [];
  if (!blobs.length || !blobs[0].url) return null;
  blobs.sort((a, b) => String(b.uploadedAt || "").localeCompare(String(a.uploadedAt || "")));
  const res = await fetch(blobs[0].url as string, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new StoreUnavailable(`storage read failed (${res.status})`);
  try {
    return (await res.json()) as PrivateRecord;
  } catch {
    throw new StoreUnavailable("stored record is unreadable");
  }
}

export class StoreUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreUnavailable";
  }
}

/** Name-based check so it still matches when modules are bundled into separate files. */
export function isStoreUnavailable(err: unknown): boolean {
  return err instanceof Error && err.name === "StoreUnavailable";
}

async function blobPutRaw(pathname: string, record: PrivateRecord) {
  const token = blobToken();
  if (!token) throw new StoreUnavailable("no storage token");
  const res = await fetch(`https://blob.vercel-storage.com/${pathname}`, {
    method: "PUT",
    headers: blobWriteHeaders(token),
    body: JSON.stringify(record),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    let code = "";
    try {
      const body = (await res.json()) as { error?: { code?: string } };
      code = String(body?.error?.code || "").replace(/[^a-z0-9_]/gi, "").slice(0, 40);
    } catch {
      /* body is optional */
    }
    throw new StoreUnavailable(`storage refused the write (${res.status}${code ? " " + code : ""})`);
  }
}

export function blobStore(): StoreIO {
  return {
    get: (path) => blobGetRaw(path),
    put: (path, record) => blobPutRaw(path, record),
  };
}

export function stripSecrets<T extends Partial<PrivateRecord>>(record: T) {
  const { secretHash: _hash, qlinkNotes: _notes, ...rest } = record;
  return rest;
}
