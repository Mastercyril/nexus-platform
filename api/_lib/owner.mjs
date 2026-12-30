import { createHash, timingSafeEqual } from "node:crypto";

/** True only when the caller sends the owner's key. With no key configured, the answer is always no. */
export function ownerApproved(req) {
  const expected = String(process.env.NEXUS_OWNER_KEY || "");
  const given = String(req.headers?.["x-nexus-owner-key"] || "");
  if (expected.length < 32 || !given) return false;
  const digest = (v) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(expected), digest(given));
}
