export default function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") return res.status(204).end();
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const id = String(body.id || "").slice(0, 40);
  if (!id) return res.status(400).json({ ok: false, error: "id required" });
  res.status(200).json({
    ok: true,
    id,
    action: "browser",
    note: "Tokens stay in this browser. Run the check from the Connectors page.",
  });
}
