import { timingSafeEqual } from "node:crypto";
import { httpError } from "./errors.mjs";

/** One state object per session. The id is the isolation boundary. */
export const USER_PREFIX = "nexus-agent/users/";

const USER_ID = /^[a-f0-9]{32}$/;
const USER_SECRET = /^[a-f0-9]{64}$/;

/** @param {unknown} id */
export function isUserId(id) {
  return typeof id === "string" && USER_ID.test(id);
}

/** @param {unknown} id */
export function assertUserId(id) {
  if (!isUserId(id)) throw httpError(401, "Invalid session");
}

export function newUserId() {
  return crypto.randomUUID().replace(/-/g, "");
}

/** @param {unknown} secret */
export function isUserSecret(secret) {
  return typeof secret === "string" && USER_SECRET.test(secret);
}

export function newUserSecret() {
  return `${crypto.randomUUID().replace(/-/g, "")}${crypto.randomUUID().replace(/-/g, "")}`;
}

/** @param {unknown} given @param {unknown} expected */
export function secretsMatch(given, expected) {
  if (!isUserSecret(given) || !isUserSecret(expected)) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** Storage key for this session only. The name is fixed so a caller cannot traverse. */
export function scopedKey(userId) {
  assertUserId(userId);
  return `${USER_PREFIX}${userId}/state.json`;
}

/**
 * Refuse a key that is not exactly this session's state object.
 * @param {string} userId
 * @param {string} key
 */
export function assertOwns(userId, key) {
  if (key !== scopedKey(userId)) throw httpError(403, "isolation violation");
}

/** @param {string} key */
export function userIdFromKey(key) {
  const match = /^nexus-agent\/users\/([a-f0-9]{32})\/state\.json$/.exec(String(key || ""));
  return match ? match[1] : null;
}

/** @param {string | null | undefined} cookieHeader */
export function userIdFromCookie(cookieHeader) {
  const match = /(?:^|;\s*)na_uid=([^;]+)/.exec(String(cookieHeader || ""));
  if (!match) return null;
  let value = match[1];
  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }
  return isUserId(value) ? value : null;
}

/** @param {Request} req */
export function userIdFromRequest(req) {
  return userIdFromCookie(req.headers.get("cookie"));
}

/** Cookie `na_sec` or header `x-nexus-secret`. Never a query param. */
export function secretFromRequest(req) {
  const header = String(req.headers.get("x-nexus-secret") || "").trim();
  if (isUserSecret(header)) return header;
  const match = /(?:^|;\s*)na_sec=([^;]+)/.exec(String(req.headers.get("cookie") || ""));
  if (!match) return null;
  let value = match[1];
  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }
  return isUserSecret(value) ? value : null;
}

/**
 * The body cannot choose a session. A missing or forged cookie is not a user.
 * @param {Request} req
 * @param {Record<string, unknown>=} body
 */
export function sessionFromRequest(req, body) {
  const id = userIdFromRequest(req);
  if (!id) throw httpError(401, "No session");
  if (body && Object.prototype.hasOwnProperty.call(body, "userId")) {
    const claimed = body.userId;
    if (claimed && claimed !== id) throw httpError(403, "isolation violation");
  }
  return id;
}
