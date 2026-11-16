// QAI2 backup engine on Cloudflare Workers AI.
// Speaks the OpenAI chat shape, so Nexus, the Colab notebook and curl all call it the same way.
// Optional shared secret: set WORKER_KEY and callers must send it as x-nexus-key.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type, authorization, x-nexus-key',
      'access-control-allow-methods': 'GET, POST, OPTIONS'
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    if (url.pathname === '/health' || (request.method === 'GET' && url.pathname === '/')) {
      return Response.json({ ok: true, engine: 'cloudflare-workers-ai', model: env.MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast' }, { headers: cors });
    }

    if (request.method !== 'POST' || !(url.pathname === '/' || url.pathname === '/v1/chat/completions')) {
      return Response.json({ error: 'not found' }, { status: 404, headers: cors });
    }

    if (env.WORKER_KEY) {
      const given = request.headers.get('x-nexus-key') || (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (given !== env.WORKER_KEY) return Response.json({ error: 'not allowed' }, { status: 403, headers: cors });
    }

    let body = {};
    try { body = await request.json(); } catch (e) { }
    const messages = Array.isArray(body.messages) ? body.messages.slice(-24).map((m) => ({ role: m.role || 'user', content: String(m.content || '').slice(0, 20000) })) : null;
    if (!messages || !messages.length) return Response.json({ error: 'messages required' }, { status: 400, headers: cors });

    const model = env.MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
    const t0 = Date.now();
    try {
      const out = await env.AI.run(model, { messages, max_tokens: Math.min(2048, Number(body.max_tokens) || 1024) });
      const text = (out && (out.response || out.text)) || '';
      if (!text) return Response.json({ error: 'model returned nothing' }, { status: 502, headers: cors });
      const payload = {
        id: 'chatcmpl-' + crypto.randomUUID(),
        object: 'chat.completion',
        model,
        choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
        usage: { total_ms: Date.now() - t0 }
      };
      if (body.stream) {
        const enc = new TextEncoder();
        const stream = new ReadableStream({
          start(c) {
            c.enqueue(enc.encode('data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\n\n'));
            c.enqueue(enc.encode('data: [DONE]\n\n'));
            c.close();
          }
        });
        return new Response(stream, { headers: { ...cors, 'content-type': 'text/event-stream' } });
      }
      return Response.json(payload, { headers: cors });
    } catch (e) {
      return Response.json({ error: 'workers ai failed: ' + String((e && e.message) || e).slice(0, 160) }, { status: 502, headers: cors });
    }
  }
};
