function json(res, data) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.end(JSON.stringify(data));
}

export default function handler(req, res) {
  if (req.method === "POST") {
    const body = typeof req.body === "string" ? safe(req.body) : req.body || {};
    const label = String(body.label || "Chamber").slice(0, 80);
    const scopes = Array.isArray(body.scopes) ? body.scopes.slice(0, 8).map(String) : [];
    const code = `chamber-${Date.now().toString(36)}`;
    json(res, {
      credential: {
        id: code,
        label,
        code,
        tokenPrefix: "chamber",
        scopes,
        createdAt: new Date().toISOString(),
        expiresAt: null,
        revoked: false,
        usageCount: 0,
        lastUsedAt: null,
      },
      apiToken: `chamber-session-${code}`,
      note: "Chamber session code. It is not stored and it does not call a remote key service.",
    });
    return;
  }
  json(res, { keys: [] });
}

function safe(raw) {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}
