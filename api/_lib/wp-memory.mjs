// src/lib/nexus-identity.ts
function normalizeCode(code) {
  return String(code || "").toLowerCase().replace(/^nx-/, "").replace(/[^a-f0-9]/g, "");
}
function isUnguessableCode(code) {
  return /^[a-f0-9]{32}$/.test(normalizeCode(code));
}

// src/lib/engines/wp-memory.ts
function wpBase() {
  return (process.env.WORDPRESS_URL || process.env.WP_URL || "").replace(/\/$/, "");
}
function wpMemoryEnabled() {
  return /^(1|true|yes|on)$/i.test(String(process.env.WP_MEMORY_ENABLED || process.env.WORDPRESS_MEMORY || ""));
}
function wpAuth() {
  const app = (process.env.WORDPRESS_APP_PASSWORD || process.env.WP_APP_PASSWORD || "").trim();
  const token = (process.env.WPCOM_TOKEN || "").trim();
  if (app.includes(":")) return "Basic " + Buffer.from(app).toString("base64");
  if (token) return `Bearer ${token}`;
  return "";
}
function memoryPageSlug(id) {
  if (!isUnguessableCode(id)) throw new Error("WordPress memory requires an unguessable id");
  return `nx-${normalizeCode(id)}`;
}
function wpCreatePayload(id, html) {
  return {
    title: "Nexus memory",
    content: html,
    slug: memoryPageSlug(id),
    status: "private"
  };
}
function htmlOf(body) {
  return body.slice(0, 5e4).split("\n").map((line) => `<p>${line.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`).join("\n");
}
async function recallMemoryPage(id) {
  if (!wpMemoryEnabled()) return { ok: false, skipped: true, disabled: true };
  const auth = wpAuth();
  const base = wpBase();
  if (!auth || !base) return { ok: false, skipped: true, disabled: true };
  let slug = "";
  try {
    slug = memoryPageSlug(id);
  } catch {
    return { ok: false, error: "unguessable id required" };
  }
  const headers = { Accept: "application/json", Authorization: auth };
  const res = await fetch(`${base}/wp-json/wp/v2/pages?slug=${slug}&status=private`, {
    headers,
    signal: AbortSignal.timeout(15e3)
  });
  if (!res.ok) return { ok: false, error: "WordPress memory did not answer" };
  const pages = await res.json();
  if (!pages?.length) return { ok: true, empty: true, slug };
  const text = (pages[0].content?.rendered || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 12e3);
  return { ok: true, empty: false, slug, id: pages[0].id, text };
}
async function writeMemoryPage(id, bodyMarkdown) {
  if (!wpMemoryEnabled()) return { ok: false, skipped: true, disabled: true };
  const auth = wpAuth();
  const base = wpBase();
  if (!auth || !base) return { ok: false, skipped: true, disabled: true };
  let slug = "";
  try {
    slug = memoryPageSlug(id);
  } catch {
    return { ok: false, error: "unguessable id required" };
  }
  const content = htmlOf(bodyMarkdown);
  const headers = {
    Authorization: auth,
    "Content-Type": "application/json",
    Accept: "application/json"
  };
  const payload = wpCreatePayload(id, content);
  const existing = await recallMemoryPage(id);
  if (existing.ok && !existing.empty && existing.id) {
    const res2 = await fetch(`${base}/wp-json/wp/v2/pages/${existing.id}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title: payload.title, content, status: "private" }),
      signal: AbortSignal.timeout(2e4)
    });
    if (!res2.ok) return { ok: false, error: "WordPress memory update failed" };
    return { ok: true, id: existing.id, slug, updated: true };
  }
  const res = await fetch(`${base}/wp-json/wp/v2/pages`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(2e4)
  });
  if (!res.ok) return { ok: false, error: "WordPress memory create failed" };
  const page = await res.json();
  return { ok: true, id: page.id, slug, updated: false };
}
export {
  memoryPageSlug,
  recallMemoryPage,
  wpCreatePayload,
  wpMemoryEnabled,
  writeMemoryPage
};
