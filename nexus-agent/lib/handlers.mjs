import { timingSafeEqual } from "node:crypto";
import { publicCatalog } from "./connectors.mjs";
import { httpError } from "./errors.mjs";
import { newUserId, newUserSecret, secretFromRequest, sessionFromRequest, userIdFromRequest } from "./isolation.mjs";
import { complete } from "./model.mjs";
import { createStorage } from "./storage.mjs";
import {
  createAgent,
  createDesk,
  createTask,
  deleteAgent,
  deleteTask,
  listAgents,
  listRuns,
  listTasks,
  runDue,
  runTask,
  updateAgent,
  updateTask,
} from "./store.mjs";

/** @param {number} status @param {Record<string, unknown>} data @param {HeadersInit=} extra */
export function json(status, data, extra) {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(data), { status, headers });
}

/** @param {string} name @param {string} value @param {Request} req */
function sessionCookie(name, value, req) {
  const proto = req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "");
  const secure = proto === "https" ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`;
}

/** @param {Request} req @param {Record<string, unknown>} body */
function requireDeskAuth(req, body) {
  const userId = sessionFromRequest(req, body);
  const secret = secretFromRequest(req);
  if (!secret) throw httpError(401, "Secret required");
  if (body && Object.prototype.hasOwnProperty.call(body, "secret")) throw httpError(403, "isolation violation");
  return { userId, secret };
}

/** @param {Request} req */
async function readBody(req) {
  if (req.method === "GET" || req.method === "HEAD") return {};
  const text = await req.text();
  if (!text.trim()) return {};
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw httpError(400, "Invalid JSON");
    return data;
  } catch (err) {
    if (err && err.status) throw err;
    throw httpError(400, "Invalid JSON");
  }
}

/** @param {unknown} err */
function toResponse(err) {
  const status = Number(err?.status) || 500;
  const error = status >= 500 ? "Nexus Agent failed" : err?.message || "Bad request";
  return json(status, { ok: false, error });
}

/**
 * @param {Request} req
 * @param {{ storage?: import("./storage.mjs").Storage | null, env?: Record<string, string | undefined>, complete?: Function, now?: () => Date, fetch?: typeof fetch }=} deps
 */
function context(req, deps = {}) {
  const env = deps.env || process.env;
  const storage = deps.storage === undefined ? createStorage(env, deps.fetch) : deps.storage;
  if (!storage) throw httpError(503, "Storage is not configured");
  const now = deps.now || (() => new Date());
  const completeFn =
    deps.complete ||
    (async (messages) => {
      if (env.NEXUS_AGENT_FAKE_MODEL === "1" && !env.VERCEL) {
        const last = messages[messages.length - 1]?.content || "";
        return { text: `Local desk reply.\n\n${last}`.slice(0, 4000), engine: "qai2", model: "josephdougherty483/qai2" };
      }
      return complete(messages, { env, fetch: deps.fetch });
    });
  return { env, storage, now, complete: completeFn, req };
}

/** @param {string | null | undefined} header @param {string} secret */
export function bearerOk(header, secret) {
  if (!secret) return false;
  const given = Buffer.from(String(header || ""));
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}

/** @param {Request} req @param {ReturnType<typeof context>} ctx */
async function handleSession(req, ctx) {
  if (req.method !== "GET" && req.method !== "POST") throw httpError(405, "Method not allowed");
  const body = await readBody(req);
  if (body.userId || body.secret) throw httpError(403, "isolation violation");
  const existingId = userIdFromRequest(req);
  const existingSecret = secretFromRequest(req);
  if (existingId && existingSecret) {
    await listAgents(ctx.storage, existingId, existingSecret);
    return json(200, { ok: true, userId: existingId, connectors: publicCatalog() });
  }
  if (existingId || existingSecret) throw httpError(401, "Secret required");
  const userId = newUserId();
  const secret = newUserSecret();
  await createDesk(ctx.storage, userId, secret);
  const headers = new Headers();
  headers.append("set-cookie", sessionCookie("na_uid", userId, req));
  headers.append("set-cookie", sessionCookie("na_sec", secret, req));
  return json(200, { ok: true, userId, connectors: publicCatalog() }, headers);
}

/** @param {Request} req @param {ReturnType<typeof context>} ctx */
async function handleAgents(req, ctx) {
  const url = new URL(req.url);
  const body = await readBody(req);
  const { userId, secret } = requireDeskAuth(req, body);
  const op = url.searchParams.get("op") || "";
  const now = ctx.now();
  if (req.method === "GET") return json(200, { ok: true, agents: await listAgents(ctx.storage, userId, secret) });
  if (req.method !== "POST") throw httpError(405, "Method not allowed");
  if (op === "update") return json(200, { ok: true, agent: await updateAgent(ctx.storage, userId, secret, body, now) });
  if (op === "delete") {
    await deleteAgent(ctx.storage, userId, secret, String(body.id || ""));
    return json(200, { ok: true });
  }
  return json(200, { ok: true, agent: await createAgent(ctx.storage, userId, secret, body, now) });
}

/** @param {Request} req @param {ReturnType<typeof context>} ctx */
async function handleTasks(req, ctx) {
  const url = new URL(req.url);
  const body = await readBody(req);
  const { userId, secret } = requireDeskAuth(req, body);
  const op = url.searchParams.get("op") || "";
  const now = ctx.now();
  if (req.method === "GET" && op === "history") {
    const runs = await listRuns(ctx.storage, userId, secret, url.searchParams.get("id") || "");
    return json(200, { ok: true, runs });
  }
  if (req.method === "GET") return json(200, { ok: true, tasks: await listTasks(ctx.storage, userId, secret) });
  if (req.method !== "POST") throw httpError(405, "Method not allowed");
  if (op === "update") return json(200, { ok: true, task: await updateTask(ctx.storage, userId, secret, body, now) });
  if (op === "delete") {
    await deleteTask(ctx.storage, userId, secret, String(body.id || ""));
    return json(200, { ok: true });
  }
  if (op === "run") {
    const result = await runTask(ctx.storage, userId, String(body.id || ""), {
      now: ctx.now,
      complete: ctx.complete,
      force: true,
      secret,
    });
    return json(200, { ok: true, ...result });
  }
  return json(200, { ok: true, task: await createTask(ctx.storage, userId, secret, body, now) });
}

/** @param {Request} req @param {ReturnType<typeof context>} ctx */
async function handleRunDue(req, ctx) {
  if (req.method !== "GET" && req.method !== "POST") throw httpError(405, "Method not allowed");
  const secret = String(ctx.env.CRON_SECRET || "");
  if (!secret) throw httpError(503, "CRON_SECRET is not configured");
  if (!bearerOk(req.headers.get("authorization"), secret)) throw httpError(401, "Unauthorized");
  const summary = await runDue(ctx.storage, { now: ctx.now, complete: ctx.complete, budget: 8 });
  return json(200, summary);
}

/**
 * @param {Request} req
 * @param {{ storage?: import("./storage.mjs").Storage | null, env?: Record<string, string | undefined>, complete?: Function, now?: () => Date, fetch?: typeof fetch }=} deps
 */
export async function handleApi(req, deps) {
  try {
    const ctx = context(req, deps);
    const path = new URL(req.url).pathname.replace(/\/+$/, "") || "/";
    if (req.method === "OPTIONS") return new Response(null, { status: 204 });
    if (path === "/api/session") return await handleSession(req, ctx);
    if (path === "/api/agents") return await handleAgents(req, ctx);
    if (path === "/api/tasks") return await handleTasks(req, ctx);
    if (path === "/api/run-due") return await handleRunDue(req, ctx);
    return json(404, { ok: false, error: "Not found" });
  } catch (err) {
    return toResponse(err);
  }
}

export async function handleSessionRequest(req, deps) {
  return handleApi(new Request(new URL("/api/session", req.url), req), deps);
}
