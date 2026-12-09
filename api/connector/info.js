export default function handler(_req, res) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  const host = _req.headers["x-forwarded-host"] || _req.headers.host || "";
  const proto = _req.headers["x-forwarded-proto"] || "https";
  res.end(
    JSON.stringify({
      endpointUrl: host ? `${proto}://${host}/api/mcp` : "/api/mcp",
      streamEndpointUrl: "/api/studio?op=stream",
      protocolVersion: "2025-03-26",
      transport: "JSON",
      authRequired: false,
      activeSessions: 0,
      tools: [],
      artifactCount: 0,
      name: "Chamber",
    }),
  );
}
