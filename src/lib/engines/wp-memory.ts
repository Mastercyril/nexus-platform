/**
 * Optional WordPress mirror. Off unless WP_MEMORY_ENABLED=1.
 * Pages are private and addressed by an unguessable id, never a 6-digit slot.
 */
import { isUnguessableCode, normalizeCode } from "../nexus-identity.ts";

function wpBase() {
  return (process.env.WORDPRESS_URL || process.env.WP_URL || "").replace(/\/$/, "");
}

export function wpMemoryEnabled() {
  return /^(1|true|yes|on)$/i.test(String(process.env.WP_MEMORY_ENABLED || process.env.WORDPRESS_MEMORY || ""));
}

function wpAuth() {
  const app = (process.env.WORDPRESS_APP_PASSWORD || process.env.WP_APP_PASSWORD || "").trim();
  const token = (process.env.WPCOM_TOKEN || "").trim();
  if (app.includes(":")) return "Basic " + Buffer.from(app).toString("base64");
  if (token) return `Bearer ${token}`;
  return "";
}

export function memoryPageSlug(id: string): string {
  if (!isUnguessableCode(id)) throw new Error("WordPress memory requires an unguessable id");
  return `nx-${normalizeCode(id)}`;
}

export function wpCreatePayload(id: string, html: string) {
  return {
    title: "Nexus memory",
    content: html,
    slug: memoryPageSlug(id),
    status: "private" as const,
  };
}

function htmlOf(body: string) {
  return body
    .slice(0, 50000)
    .split("\n")
    .map((line) => `<p>${line.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`)
    .join("\n");
}

export async function recallMemoryPage(id: string) {
  if (!wpMemoryEnabled()) return { ok: false as const, skipped: true as const, disabled: true as const };
  const auth = wpAuth();
  const base = wpBase();
  if (!auth || !base) return { ok: false as const, skipped: true as const, disabled: true as const };
  let slug = "";
  try {
    slug = memoryPageSlug(id);
  } catch {
    return { ok: false as const, error: "unguessable id required" };
  }
  const headers: Record<string, string> = { Accept: "application/json", Authorization: auth };
  const res = await fetch(`${base}/wp-json/wp/v2/pages?slug=${slug}&status=private`, {
    headers,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return { ok: false as const, error: "WordPress memory did not answer" };
  const pages = (await res.json()) as { id: number; content?: { rendered?: string } }[];
  if (!pages?.length) return { ok: true as const, empty: true as const, slug };
  const text = (pages[0].content?.rendered || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 12000);
  return { ok: true as const, empty: false as const, slug, id: pages[0].id, text };
}

export async function writeMemoryPage(id: string, bodyMarkdown: string) {
  if (!wpMemoryEnabled()) return { ok: false as const, skipped: true as const, disabled: true as const };
  const auth = wpAuth();
  const base = wpBase();
  if (!auth || !base) return { ok: false as const, skipped: true as const, disabled: true as const };
  let slug = "";
  try {
    slug = memoryPageSlug(id);
  } catch {
    return { ok: false as const, error: "unguessable id required" };
  }
  const content = htmlOf(bodyMarkdown);
  const headers: Record<string, string> = {
    Authorization: auth,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const payload = wpCreatePayload(id, content);
  const existing = await recallMemoryPage(id);
  if (existing.ok && !existing.empty && existing.id) {
    const res = await fetch(`${base}/wp-json/wp/v2/pages/${existing.id}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title: payload.title, content, status: "private" }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return { ok: false as const, error: "WordPress memory update failed" };
    return { ok: true as const, id: existing.id, slug, updated: true as const };
  }
  const res = await fetch(`${base}/wp-json/wp/v2/pages`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return { ok: false as const, error: "WordPress memory create failed" };
  const page = (await res.json()) as { id?: number };
  return { ok: true as const, id: page.id, slug, updated: false as const };
}
