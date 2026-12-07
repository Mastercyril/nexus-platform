/**
 * /api/memory — long-term server memory by person slot (Blob + optional WP mirror).
 */
function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Person-Code");
}
function memorySlot(personCode) {
  const s = String(personCode || "guest").trim() || "guest";
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 900000 + 100000;
}
function clientIp(req) {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length) return xf.split(",")[0].trim();
  return req.headers["x-real-ip"] || "";
}
function ipFingerprint(ip) {
  const s = String(ip || "unknown");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `ip-${(h >>> 0).toString(16)}`;
}
function emptyRecord(personCode, slot) {
  return { version: 22, personCode, slot, facts: [], entries: [], episodes: [], updatedAt: Date.now() };
}
function pathFor(slot) { return `nexus-memory/slot-${slot}.json`; }

async function blobPut(pathname, body) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN not configured");
  // Prefer SDK-compatible REST: allow overwrite via delete+put fallback
  const headers = {
    Authorization: `Bearer ${token}`,
    "x-api-version": "7",
    "x-content-type": "text/plain",
    "x-add-random-suffix": "0",
    "x-access": "private",
  };
  let res = await fetch(`https://blob.vercel-storage.com/${pathname}`, {
    method: "PUT",
    headers: { ...headers, "x-allow-overwrite": "true" },
    body: typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 400 || res.status === 409) {
    // list + delete old then rewrite
    try {
      const list = await fetch(`https://blob.vercel-storage.com?prefix=${encodeURIComponent(pathname)}&limit=5`, {
        headers: { Authorization: `Bearer ${token}`, "x-api-version": "7" },
        signal: AbortSignal.timeout(12000),
      });
      const data = await list.json();
      for (const b of data?.blobs || []) {
        await fetch(b.url, { method: "DELETE", headers: { Authorization: `Bearer ${token}`, "x-api-version": "7" } }).catch(() => {});
      }
    } catch { /* ignore */ }
    res = await fetch(`https://blob.vercel-storage.com/${pathname}`, {
      method: "PUT",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  }
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Blob put HTTP ${res.status} ${t.slice(0, 180)}`);
  }
  return res.json().catch(() => ({}));
}
async function blobGet(pathname) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN not configured");
  const list = await fetch(`https://blob.vercel-storage.com?prefix=${encodeURIComponent(pathname)}&limit=5`, {
    headers: { Authorization: `Bearer ${token}`, "x-api-version": "7" },
    signal: AbortSignal.timeout(15000),
  });
  if (!list.ok) return null;
  const data = await list.json();
  const blobs = data?.blobs || [];
  if (!blobs.length) return null;
  // newest first if available
  blobs.sort((a, b) => String(b.uploadedAt || "").localeCompare(String(a.uploadedAt || "")));
  const res = await fetch(blobs[0].url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) return null;
  const text = await res.text();
  try { return JSON.parse(text); } catch { return null; }
}

async function mirrorWordpress(slot, record) {
  const base = (process.env.WORDPRESS_URL || "https://13thchamberllc.com").replace(/\/$/, "");
  const app = (process.env.WORDPRESS_APP_PASSWORD || process.env.WP_APP_PASSWORD || "").trim();
  const tok = (process.env.WPCOM_TOKEN || "").trim();
  let auth = "";
  if (app.includes(":")) auth = "Basic " + Buffer.from(app).toString("base64");
  else if (tok) auth = `Bearer ${tok}`;
  if (!auth) return { skipped: true };
  const slug = `nexus-memory-${slot}`;
  const text = [
    `Person: ${record.personCode}`, `Slot: ${slot}`, `Updated: ${new Date(record.updatedAt).toISOString()}`,
    "", "Facts:", ...(record.facts || []).map((f) => `- ${f}`),
    "", "Entries:", ...(record.entries || []).map((e) => `### ${e.title}\n${e.body}`),
  ].join("\n").slice(0, 50000);
  const content = text.split("\n").map((l) => `<p>${l.replace(/&/g,"&amp;").replace(/</g,"&lt;")}</p>`).join("\n");
  const headers = { Authorization: auth, "Content-Type": "application/json", Accept: "application/json" };
  try {
    const find = await fetch(`${base}/wp-json/wp/v2/pages?slug=${slug}&status=publish,draft,private`, { headers, signal: AbortSignal.timeout(15000) });
    const pages = find.ok ? await find.json() : [];
    if (pages?.[0]?.id) {
      const res = await fetch(`${base}/wp-json/wp/v2/pages/${pages[0].id}`, {
        method: "POST", headers,
        body: JSON.stringify({ title: `Nexus Memory ${slot}`, content, status: "private" }),
        signal: AbortSignal.timeout(20000),
      });
      return { ok: res.ok, id: pages[0].id, updated: true };
    }
    const res = await fetch(`${base}/wp-json/wp/v2/pages`, {
      method: "POST", headers,
      body: JSON.stringify({ title: `Nexus Memory ${slot}`, content, slug, status: "private" }),
      signal: AbortSignal.timeout(20000),
    });
    const page = res.ok ? await res.json() : {};
    return { ok: res.ok, id: page.id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  const q = req.query || {};
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  let personCode = body.personCode || q.personCode || req.headers["x-person-code"] || "";
  if (!personCode) personCode = ipFingerprint(clientIp(req));
  const slot = Number(body.slot || q.slot) || memorySlot(personCode);

  try {
    if (req.method === "GET") {
      const data = await blobGet(pathFor(slot));
      return res.status(200).json({
        ok: true, personCode, slot, empty: !data,
        data: data || emptyRecord(personCode, slot),
        blob: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
        wp_mirror: Boolean(process.env.WORDPRESS_APP_PASSWORD || process.env.WP_APP_PASSWORD || process.env.WPCOM_TOKEN),
      });
    }
    if (req.method === "POST") {
      const action = body.action || "save";
      let record = (await blobGet(pathFor(slot))) || emptyRecord(personCode, slot);
      record.personCode = personCode;
      record.slot = slot;
      record.updatedAt = Date.now();
      if (action === "add_fact" && body.fact) {
        const line = String(body.fact).trim().slice(0, 2000);
        if (line) record.facts = [...(record.facts || []).filter((f) => f !== line), line].slice(-200);
      } else if (action === "add_entry" && body.entry) {
        const e = body.entry;
        record.entries = [{
          id: e.id || Math.random().toString(36).slice(2, 10),
          title: String(e.title || "note").slice(0, 120),
          body: String(e.body || "").slice(0, 8000),
          kind: e.kind || "note",
          ts: e.ts || Date.now(),
        }, ...(record.entries || [])].slice(0, 400);
      } else if (action === "add_episode" && body.episode) {
        record.episodes = [{ ts: Date.now(), ...body.episode }, ...(record.episodes || [])].slice(0, 500);
      } else if (action === "save" && body.data) {
        if (Array.isArray(body.data.facts)) record.facts = body.data.facts.slice(-200);
        if (Array.isArray(body.data.entries)) record.entries = body.data.entries.slice(-400);
        if (Array.isArray(body.data.episodes)) record.episodes = body.data.episodes.slice(-500);
      } else if (action === "clear") {
        record.facts = []; record.entries = []; record.episodes = [];
      }
      await blobPut(pathFor(slot), JSON.stringify(record));
      const wp = await mirrorWordpress(slot, record);
      return res.status(200).json({
        ok: true, personCode, slot, saved: true, wp,
        data: { facts: record.facts.length, entries: record.entries.length, episodes: (record.episodes || []).length, updatedAt: record.updatedAt },
      });
    }
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}
