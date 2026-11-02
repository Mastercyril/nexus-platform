// Local dev server for manual MCP/sync probing: NEXUS_STORE=memory node test/_local.mjs <port>
import { serve } from './_server.mjs';
const routes = { '/api/mcp': (await import('../api/mcp.js')).default, '/api/sync': (await import('../api/sync.js')).default, '/api/chat': (await import('../api/chat.js')).default, '/api/qai2': (await import('../api/qai2.js')).default };
const { url } = await serve(routes); console.log('listening ' + url);
