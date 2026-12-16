export default function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") return res.status(204).end();
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const rows = (Array.isArray(body.connectors) ? body.connectors : []).slice(0, 24).map((row) => ({
    id: String(row?.id || "").slice(0, 40),
    name: String(row?.name || row?.id || "").slice(0, 80),
    extra: String(row?.extra || "").slice(0, 300),
    connected: Boolean(row?.connected || row?.hasKey),
  })).filter((row) => row.id);
  const context = rows.map((row) => `- ${row.name} (${row.id})${row.extra ? `: ${row.extra}` : ""}${row.connected ? " · connected" : ""}`).join("\n");
  res.status(200).json({
    ok: true,
    connectors: rows,
    context: context ? `Connected services for this person:\n${context}` : "",
  });
}
