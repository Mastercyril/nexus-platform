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
  threads?: unknown[];
  policy?: Record<string, unknown>;
  factMeta?: Record<string, unknown>;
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

type BlobSdk = {
  put(path: string, body: string, opts: Record<string, unknown>): Promise<unknown>;
  get(path: string, opts: Record<string, unknown>): Promise<{ statusCode?: number; stream?: ReadableStream } | null>;
};

let sdkOverride: BlobSdk | null = null;
/** Tests inject a fake SDK here. */
export function useBlobSdk(sdk: BlobSdk | null) {
  sdkOverride = sdk;
}

async function sdk(): Promise<BlobSdk> {
  if (sdkOverride) return sdkOverride;
  if (!blobToken()) throw new StoreUnavailable("no storage token");
  return (await import("@vercel/blob")) as unknown as BlobSdk;
}

function reason(err: unknown, what: string): StoreUnavailable {
  const name = err instanceof Error ? err.constructor.name : "Error";
  const msg = err instanceof Error ? err.message : "";
  const code = msg.replace(/^Vercel Blob:\s*/i, "").replace(/[^a-zA-Z0-9 _.,:()-]/g, "").slice(0, 70);
  return new StoreUnavailable(`${what} (${name}${code ? ": " + code : ""})`);
}

async function blobGetRaw(pathname: string): Promise<PrivateRecord | null> {
  const blob = await sdk();
  let result;
  try {
    result = await blob.get(pathname, { access: "private", token: blobToken() || undefined, useCache: false });
  } catch (err) {
    // Only a missing record means "new visitor". A missing STORE or any other error must not.
    if (err instanceof Error && err.constructor.name === "BlobNotFoundError") return null;
    throw reason(err, "storage read failed");
  }
  if (!result || result.statusCode === 404 || !result.stream) return null;
  try {
    const text = await new Response(result.stream).text();
    return JSON.parse(text) as PrivateRecord;
  } catch {
    throw new StoreUnavailable("stored record is unreadable");
  }
}

async function blobPutRaw(pathname: string, record: PrivateRecord) {
  const blob = await sdk();
  try {
    await blob.put(pathname, JSON.stringify(record), {
      access: "private",
      token: blobToken() || undefined,
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  } catch (err) {
    throw reason(err, "storage refused the write");
  }
}

function supabaseUrl() {
  return (process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
}

function supabaseKey() {
  return (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "").trim();
}

function memoryAccessToken() {
  return (process.env.NEXUS_MEMORY_TOKEN || "").trim();
}

function supabaseConfigured() {
  return Boolean(supabaseUrl() && supabaseKey() && memoryAccessToken());
}

async function supabaseRpc(fn: string, body: Record<string, unknown>): Promise<Response> {
  return fetch(`${supabaseUrl()}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: supabaseKey(),
      Authorization: `Bearer ${supabaseKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
}

async function supabaseGetRaw(pathname: string): Promise<PrivateRecord | null> {
  let res: Response;
  try {
    res = await supabaseRpc("nexus_memory_get", { p_path: pathname, p_token: memoryAccessToken() });
  } catch (err) {
    throw reason(err, "storage read failed");
  }
  if (!res.ok) throw new StoreUnavailable(`storage read failed (HTTP ${res.status})`);
  const text = await res.text();
  if (!text || text === "null") return null;
  try {
    const parsed = JSON.parse(text) as PrivateRecord | null;
    return parsed;
  } catch {
    throw new StoreUnavailable("stored record is unreadable");
  }
}

async function supabasePutRaw(pathname: string, record: PrivateRecord) {
  let res: Response;
  try {
    res = await supabaseRpc("nexus_memory_put", {
      p_path: pathname,
      p_record: record,
      p_token: memoryAccessToken(),
    });
  } catch (err) {
    throw reason(err, "storage refused the write");
  }
  if (!res.ok) throw new StoreUnavailable(`storage refused the write (HTTP ${res.status})`);
}

async function withBlobFallback<T>(primary: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  try {
    return await primary();
  } catch (err) {
    if (!blobToken()) throw err;
    try {
      return await fallback();
    } catch {
      throw err;
    }
  }
}

export function blobStore(): StoreIO {
  if (!sdkOverride && supabaseConfigured()) {
    return {
      get: (path) => withBlobFallback(() => supabaseGetRaw(path), () => blobGetRaw(path)),
      put: (path, record) => withBlobFallback(() => supabasePutRaw(path, record), () => blobPutRaw(path, record)),
    };
  }
  return {
    get: (path) => blobGetRaw(path),
    put: (path, record) => blobPutRaw(path, record),
  };
}

export function stripSecrets<T extends Partial<PrivateRecord>>(record: T) {
  const { secretHash: _hash, qlinkNotes: _notes, ...rest } = record;
  return rest;
}
