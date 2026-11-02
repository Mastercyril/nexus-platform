// Minimal Vercel-style adapter so API handlers can be exercised over real HTTP (SSE tests, local MCP clients).
import http from 'node:http';
export function serve(routes) {
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    let path = u.pathname; const query = Object.fromEntries(u.searchParams);
    if (path === '/api/mcp/sse' || path === '/v1/sse') { path = '/api/mcp'; query.transport = 'sse'; }
    const h = routes[path]; if (!h) { res.statusCode = 404; return res.end('nf'); }
    req.query = query;
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (j) => { if (!res.headersSent) res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(j)); return res; };
    if (req.method === 'POST') { let d = ''; for await (const c of req) d += c; try { req.body = d ? JSON.parse(d) : {}; } catch { req.body = d; } }
    try { await h(req, res); } catch (e) { if (!res.headersSent) res.status(500).json({ error: String(e.message) }); else res.end(); }
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, url: `http://127.0.0.1:${srv.address().port}` })));
}
