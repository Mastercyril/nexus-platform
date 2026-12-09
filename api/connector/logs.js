export default function handler(req, res) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "DELETE") {
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  res.end(JSON.stringify({ logs: [], artifacts: [], activeSessions: 0 }));
}
