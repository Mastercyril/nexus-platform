/**
 * Authenticated memory and evolve handlers.
 * Callers without a matching secret get no record contents.
 */
import { isUnguessableCode } from "./nexus-identity.ts";
import {
  isStoreUnavailable,
  loadRecord,
  saveRecord,
  stripSecrets,
  type PrivateRecord,
  type StoreIO,
} from "./private-store.ts";

export type PrivateBody = {
  action?: string;
  fact?: string;
  entry?: { id?: string; title?: string; body?: string; kind?: string; ts?: number };
  episode?: Record<string, unknown>;
  data?: { facts?: unknown; entries?: unknown; episodes?: unknown };
  evolve?: Record<string, unknown>;
  note?: string;
};

function asStrings(value: unknown, max: number, each: number) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item || "").slice(0, each)).filter(Boolean).slice(-max);
}

export async function handlePrivateRecord(
  method: string,
  code: string,
  secret: string,
  body: PrivateBody,
  io: StoreIO,
  kind: "memory" | "evolve" | "qlink",
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!isUnguessableCode(code)) return { status: 401, body: { ok: false } };
  let loaded;
  try {
    loaded = await loadRecord(io, code, secret);
  } catch (err) {
    if (isStoreUnavailable(err)) return { status: 503, body: { ok: false, error: "memory storage unavailable", reason: String((err as Error).message).slice(0, 80) } };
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
        data: stripSecrets(record),
      },
    };
  }

  if (method !== "POST") return { status: 405, body: { ok: false } };
  applyAction(record, body, kind);
  try {
    await saveRecord(io, code, record);
  } catch (err) {
    if (isStoreUnavailable(err)) return { status: 503, body: { ok: false, error: "memory storage unavailable", reason: String((err as Error).message).slice(0, 80) } };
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
        episodes: record.episodes.length,
      },
    },
  };
}

function applyAction(record: PrivateRecord, body: PrivateBody, kind: "memory" | "evolve" | "qlink") {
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
    const line = String(body.fact).trim().slice(0, 2000);
    if (line) record.facts = [...record.facts.filter((fact) => fact !== line), line].slice(-200);
  } else if (action === "add_entry" && body.entry) {
    record.entries = [
      {
        id: body.entry.id || Math.random().toString(36).slice(2, 10),
        title: String(body.entry.title || "note").slice(0, 120),
        body: String(body.entry.body || "").slice(0, 8000),
        kind: body.entry.kind || "note",
        ts: body.entry.ts || Date.now(),
      },
      ...record.entries,
    ].slice(0, 400);
  } else if (action === "add_episode" && body.episode) {
    record.episodes = [{ ts: Date.now(), ...body.episode }, ...record.episodes].slice(0, 200);
  } else if (action === "save" && body.data) {
    if (Array.isArray(body.data.facts)) record.facts = asStrings(body.data.facts, 200, 2000);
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

export function readIdentityHeaders(headers: Record<string, string | string[] | undefined>) {
  const code = String(headers["x-nexus-code"] || headers["X-Nexus-Code"] || "");
  const secret = String(headers["x-nexus-secret"] || headers["X-Nexus-Secret"] || "");
  return { code, secret };
}
