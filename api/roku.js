/**
 * NEXUS Roku bridge — External Control Protocol proxy.
 * Browser cannot call Roku LAN directly (no CORS); this proxies keypress/apps/query.
 * Ops: keypress | keydown | keyup | launch | apps | device | input
 * Body: { op, host, key?, appId?, text? }
 * 13th Chamber LLC · NEXUS
 */
function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.end(JSON.stringify(data));
}

function hostOk(host) {
  const h = String(host || "").trim().replace(/^https?:\/\//, "").split("/")[0].split(":")[0];
  // allow private LAN + localhost only (safety)
  if (!h) return null;
  if (h === "localhost" || h === "127.0.0.1") return h;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return null;
  const a = m.map(Number);
  const priv =
    a[1] === 10 ||
    (a[1] === 172 && a[2] >= 16 && a[2] <= 31) ||
    (a[1] === 192 && a[2] === 168);
  return priv ? h : null;
}

async function rokuFetch(host, path, method = "GET", body) {
  const url = `http://${host}:8060${path}`;
  const ctrl = AbortSignal.timeout(8000);
  const res = await fetch(url, {
    method,
    body: body || undefined,
    signal: ctrl,
    headers: body ? { "Content-Type": "application/x-www-form-urlencoded" } : undefined,
  });
  const text = await res.text();
  return { status: res.status, text };
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") return send(res, 204, {});
  let body = {};
  try {
    if (req.method === "POST") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString("utf8");
      body = raw ? JSON.parse(raw) : {};
    }
  } catch {
    return send(res, 400, { ok: false, error: "Invalid JSON" });
  }
  const url = new URL(req.url || "/", "http://x");
  const op = String(body.op || url.searchParams.get("op") || "device").toLowerCase();
  const host = hostOk(body.host || url.searchParams.get("host"));
  if (!host) {
    return send(res, 400, {
      ok: false,
      error: "host must be a private LAN IP (e.g. 192.168.1.20). Roku and this server must reach that network.",
      note: "On Vercel cloud the proxy cannot reach your home LAN. Use local NEXUS or a tunnel; phone on same Wi‑Fi can still use WebSocket/local helper later.",
    });
  }

  try {
    if (op === "device" || op === "info") {
      const r = await rokuFetch(host, "/query/device-info");
      return send(res, 200, { ok: r.status < 400, host, xml: r.text.slice(0, 8000) });
    }
    if (op === "apps") {
      const r = await rokuFetch(host, "/query/apps");
      return send(res, 200, { ok: r.status < 400, host, xml: r.text.slice(0, 12000) });
    }
    if (op === "keypress" || op === "keydown" || op === "keyup") {
      const key = String(body.key || "").trim();
      if (!key) return send(res, 400, { ok: false, error: "key required (Home, Select, Up, …)" });
      const path = `/${op}/${encodeURIComponent(key)}`;
      const r = await rokuFetch(host, path, "POST");
      return send(res, 200, { ok: r.status < 400, host, key, op, status: r.status });
    }
    if (op === "launch") {
      const appId = String(body.appId || body.app || "").trim();
      if (!appId) return send(res, 400, { ok: false, error: "appId required" });
      const r = await rokuFetch(host, `/launch/${encodeURIComponent(appId)}`, "POST");
      return send(res, 200, { ok: r.status < 400, host, appId, status: r.status });
    }
    if (op === "input" || op === "literal") {
      // type text: sequential Lit_* keypresses
      const text = String(body.text || "");
      const results = [];
      for (const ch of text) {
        const lit = "Lit_" + encodeURIComponent(ch);
        const r = await rokuFetch(host, `/keypress/${lit}`, "POST");
        results.push({ ch, status: r.status });
      }
      return send(res, 200, { ok: true, host, typed: text.length, results: results.slice(0, 40) });
    }
    return send(res, 400, { ok: false, error: "Unknown op. Use device|apps|keypress|keydown|keyup|launch|input" });
  } catch (e) {
    return send(res, 502, {
      ok: false,
      error: String(e?.message || e),
      hint: "Cloud deploy cannot reach home Roku. Run NEXUS locally on the same Wi‑Fi, or use the on-page direct mode from a device that can hit :8060.",
    });
  }
}
