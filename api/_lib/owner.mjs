import { createHash, timingSafeEqual } from "node:crypto";

/** The owner's key arrives as X-Nexus-Owner-Key or as Authorization: Bearer. */
function givenKey(req) {
  const named = String(req.headers?.["x-nexus-owner-key"] || "").trim();
  return named || (/^Bearer\s+(\S+)\s*$/i.exec(String(req.headers?.authorization || ""))?.[1] ?? "");
}

/** True only when the caller sends the owner's key. With no key configured, the answer is always no. */
export function ownerApproved(req) {
  const expected = String(process.env.NEXUS_OWNER_KEY || "").trim();
  const given = givenKey(req);
  if (expected.length < 32 || !given) return false;
  const digest = (v) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(expected), digest(given));
}

/** Why an owner key was refused, without revealing anything about its value. */
export function ownerProblem(req) {
  if (!givenKey(req)) return "";
  if (String(process.env.NEXUS_OWNER_KEY || "").trim().length < 32) return "NEXUS_OWNER_KEY on the server is missing or shorter than 32 characters.";
  return ownerApproved(req) ? "" : "The owner key sent does not match NEXUS_OWNER_KEY on the server.";
}
