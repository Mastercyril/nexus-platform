/**
 * Android app memory sync. Private per user. Requires the hub key.
 * Stored separately from person-code records so a guessed user id cannot read them.
 */
import { createHash, timingSafeEqual } from "node:crypto";

const USER_RE = /^[a-z0-9-]{3,64}$/;
const MAX_MEMORIES = 400;
const MAX_SKILLS = 80;

function digest(value) {
  return createHash("sha256").update(String(value)).digest();
}

function givenSyncKey(req) {
  const named = String(req.headers?.["x-nexus-key"] || req.headers?.["x-nexus-owner-key"] || "").trim();
  if (named) return named;
  return /^Bearer\s+(\S+)\s*$/i.exec(String(req.headers?.authorization || ""))?.[1] ?? "";
}

function configuredSyncKeys(env = process.env) {
  return [env.NEXUS_OWNER_KEY, env.NEXUS_API_KEY, env.NEXUS_SYNC_KEY]
    .map((v) => String(v || "").trim())
    .filter((v) => v.length >= 16);
}

export function syncKeyApproved(req, env = process.env) {
  const given = givenSyncKey(req);
  const expected = configuredSyncKeys(env);
  if (!given || !expected.length) return false;
  const got = digest(given);
  return expected.some((key) => timingSafeEqual(got, digest(key)));
}

export function normalizeSyncUser(raw) {
  const value = String(raw || "").trim().toLowerCase();
  return USER_RE.test(value) ? value : "";
}

function syncPath(user) {
  return `nexus-app-sync/${user}.json`;
}

function clip(value, n) {
  return String(value || "").slice(0, n);
}

function asTags(value) {
  if (!Array.isArray(value)) return [];
  return value.map((t) => clip(t, 40)).filter(Boolean).slice(0, 12);
}

function memoryId(row) {
  return clip(row?.id || row?.client_id || "", 80);
}

function normalizeMemory(row, nowIso) {
  const clientId = clip(row?.client_id || "", 80);
  const id = clip(row?.id || clientId || "", 80);
  if (!id && !clientId) return null;
  return {
    id: id || clientId,
    client_id: clientId || id,
    client_ids: [...new Set([clientId, id, ...(Array.isArray(row?.client_ids) ? row.client_ids : [])].map((v) => clip(v, 80)).filter(Boolean))].slice(0, 8),
    kind: clip(row?.kind || "FACTUAL", 40),
    topic: clip(row?.topic || row?.title || "", 120),
    summary: clip(row?.summary || row?.content || "", 2000),
    details: clip(row?.details || row?.content || row?.summary || "", 4000),
    importance: Number.isFinite(Number(row?.importance)) ? Number(row.importance) : null,
    tags: asTags(row?.tags),
    source: clip(row?.source || "android", 40),
    ts: clip(row?.ts || nowIso, 40),
    updated: nowIso,
  };
}

function normalizeSkill(row) {
  const name = clip(row?.name || "", 120);
  if (!name) return null;
  return {
    id: clip(row?.id || name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), 80),
    name,
    category: clip(row?.category || "", 80),
    description: clip(row?.description || "", 400),
    triggerKeywords: asTags(row?.triggerKeywords || row?.trigger_keywords),
    systemPromptInjection: clip(row?.systemPromptInjection || row?.system_prompt || "", 2000),
    proficiencyScore: Number.isFinite(Number(row?.proficiencyScore)) ? Number(row.proficiencyScore) : 0.9,
  };
}

function emptySync(user) {
  return { user, memories: [], skills: [], updatedAt: 0 };
}

function sinceMs(since) {
  if (!since) return 0;
  const t = Date.parse(String(since));
  return Number.isFinite(t) ? t : 0;
}

function visibleMemories(record, since) {
  const cut = sinceMs(since);
  const rows = Array.isArray(record.memories) ? record.memories : [];
  if (!cut) return rows;
  return rows.filter((row) => {
    const t = Date.parse(row.updated || row.ts || "") || 0;
    return t >= cut;
  });
}

export async function handleAppSync(req, io, env = process.env) {
  if (!syncKeyApproved(req, env)) {
    return { status: configuredSyncKeys(env).length ? 401 : 503, body: { ok: false, error: "sync key required" } };
  }
  const url = new URL(req.url || "/api/sync", "http://localhost");
  const body = req.method === "POST"
    ? (typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {})
    : {};
  const user = normalizeSyncUser(body.user || url.searchParams.get("user") || req.query?.user);
  if (!user) return { status: 400, body: { ok: false, error: "user required" } };

  const nowIso = new Date().toISOString();
  let record = emptySync(user);
  try {
    const stored = await io.get(syncPath(user));
    if (stored && typeof stored === "object") {
      record = {
        user,
        memories: Array.isArray(stored.memories) ? stored.memories : [],
        skills: Array.isArray(stored.skills) ? stored.skills : [],
        updatedAt: Number(stored.updatedAt) || 0,
      };
    }
  } catch {
    return { status: 503, body: { ok: false, error: "memory storage unavailable" } };
  }

  if (req.method === "GET") {
    const since = url.searchParams.get("since") || req.query?.since || "";
    return {
      status: 200,
      body: {
        ok: true,
        user,
        now: nowIso,
        memories: visibleMemories(record, since),
        skills: record.skills,
      },
    };
  }

  if (req.method !== "POST") return { status: 405, body: { ok: false, error: "GET or POST" } };

  const incomingMem = Array.isArray(body.memories) ? body.memories : [];
  const incomingSkills = Array.isArray(body.skills) ? body.skills : [];
  const byId = new Map(record.memories.map((row) => [memoryId(row), row]));
  const pushed = [];
  const rejected = [];
  for (const raw of incomingMem.slice(0, MAX_MEMORIES)) {
    const row = normalizeMemory(raw, nowIso);
    if (!row) {
      rejected.push({ client_id: clip(raw?.client_id || "", 80), error: "invalid memory" });
      continue;
    }
    byId.set(row.id, { ...(byId.get(row.id) || {}), ...row });
    pushed.push({ client_id: row.client_id, id: row.id });
  }
  const skillsByName = new Map(record.skills.map((row) => [String(row.name || "").toLowerCase(), row]));
  for (const raw of incomingSkills.slice(0, MAX_SKILLS)) {
    const row = normalizeSkill(raw);
    if (!row) continue;
    skillsByName.set(row.name.toLowerCase(), { ...(skillsByName.get(row.name.toLowerCase()) || {}), ...row });
  }
  record = {
    user,
    memories: [...byId.values()].slice(-MAX_MEMORIES),
    skills: [...skillsByName.values()].slice(-MAX_SKILLS),
    updatedAt: Date.now(),
  };
  try {
    await io.put(syncPath(user), record);
  } catch {
    return { status: 503, body: { ok: false, error: "memory storage unavailable" } };
  }
  const since = body.since || "";
  return {
    status: 200,
    body: {
      ok: true,
      user,
      now: nowIso,
      pushed: { memories: pushed, rejected },
      memories: visibleMemories(record, since),
      skills: record.skills,
      pull: {
        user,
        now: nowIso,
        memories: visibleMemories(record, since),
        skills: record.skills,
      },
    },
  };
}
