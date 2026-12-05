/**
 * WordPress memory datacenter helpers.
 * Each Nexus person code maps to a stable numeric slot; conversation snapshots
 * are stored as WordPress pages under a Memory parent when WP credentials exist.
 * This is independent of QAI2 and Puter model routing.
 */

function wpBase() {
  return (process.env.WORDPRESS_URL || process.env.WP_URL || "https://13thchamberllc.com").replace(/\/$/, "");
}

function wpAuth() {
  // Application password as "user:pass" or WPCOM token
  const app = (process.env.WORDPRESS_APP_PASSWORD || process.env.WP_APP_PASSWORD || "").trim();
  const token = (process.env.WPCOM_TOKEN || "").trim();
  if (app.includes(":")) {
    return "Basic " + Buffer.from(app).toString("base64");
  }
  if (token) return `Bearer ${token}`;
  return "";
}

/** Stable positive int from person code / user id string. */
export function memorySlot(personCode: string): number {
  const s = String(personCode || "guest").trim() || "guest";
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 900000 + 100000; // 6-digit slot 100000–999999
}

export async function recallMemoryPage(slot: number) {
  const auth = wpAuth();
  const url = `${wpBase()}/wp-json/wp/v2/pages?slug=nexus-memory-${slot}&status=publish,draft,private`;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (auth) headers.Authorization = auth;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  if (!res.ok) return { ok: false as const, error: `WordPress memory HTTP ${res.status}` };
  const pages = (await res.json()) as { id: number; content?: { rendered?: string }; link?: string }[];
  if (!pages?.length) return { ok: true as const, empty: true as const, slot };
  const html = pages[0].content?.rendered || "";
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 12000);
  return { ok: true as const, empty: false as const, slot, id: pages[0].id, link: pages[0].link, text };
}

export async function writeMemoryPage(slot: number, title: string, bodyMarkdown: string) {
  const auth = wpAuth();
  if (!auth) return { ok: false as const, error: "WordPress credentials not set on the host" };
  const slug = `nexus-memory-${slot}`;
  const content = bodyMarkdown
    .slice(0, 50000)
    .split("\n")
    .map((line) => `<p>${line.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`)
    .join("\n");

  const existing = await recallMemoryPage(slot);
  const headers: Record<string, string> = {
    Authorization: auth,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (existing.ok && !existing.empty && existing.id) {
    const res = await fetch(`${wpBase()}/wp-json/wp/v2/pages/${existing.id}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title, content, status: "private" }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return { ok: false as const, error: `WordPress update HTTP ${res.status}` };
    return { ok: true as const, id: existing.id, slot, updated: true as const };
  }
  const res = await fetch(`${wpBase()}/wp-json/wp/v2/pages`, {
    method: "POST",
    headers,
    body: JSON.stringify({ title: title || `Nexus Memory ${slot}`, content, slug, status: "private" }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return { ok: false as const, error: `WordPress create HTTP ${res.status}` };
  const page = (await res.json()) as { id?: number };
  return { ok: true as const, id: page.id, slot, updated: false as const };
}
