// Nexus · Tavus bridge. Server-side only, so the browser never has to expose the key in
// a page source and CORS never blocks us. Key comes from the deployment env if present,
// otherwise from the x-tavus-key header the caller supplies (his own private page).
const API = 'https://tavusapi.com/v2';

function json(res, status, body) {
  res.status(status).setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

async function tavus(path, key, method = 'GET', body) {
  const r = await fetch(API + path, {
    method,
    headers: { 'x-api-key': key, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch (e) { data = { raw: text.slice(0, 400) }; }
  return { ok: r.ok, status: r.status, data };
}

export default async function handler(req, res) {
  const key = process.env.TAVUS_API_KEY || req.headers['x-tavus-key'];
  if (!key) return json(res, 400, { error: 'no Tavus key: set TAVUS_API_KEY on the deployment, or send x-tavus-key' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const action = (req.method === 'GET' ? req.query.action : body.action) || req.query.action || body.action;

  try {
    if (action === 'replicas') {
      const r = await tavus('/replicas?limit=40', key);
      return json(res, r.ok ? 200 : r.status, r.data);
    }
    if (action === 'voices') {
      const r = await tavus('/voices', key);
      return json(res, r.ok ? 200 : r.status, r.data);
    }
    if (action === 'videos') {
      const r = await tavus('/videos?limit=40', key);
      return json(res, r.ok ? 200 : r.status, r.data);
    }
    if (action === 'video') {
      const id = body.video_id || req.query.video_id;
      if (!id) return json(res, 400, { error: 'video_id required' });
      const r = await tavus('/videos/' + encodeURIComponent(id), key);
      return json(res, r.ok ? 200 : r.status, r.data);
    }
    if (action === 'create') {
      const { replica_id, script, video_name, start_with_wave, background_url, voice_settings } = body;
      if (!replica_id || !script) return json(res, 400, { error: 'replica_id and script are required' });
      const payload = {
        replica_id,
        script: String(script).slice(0, 20000),
        video_name: video_name || ('Nexus — ' + new Date().toISOString().slice(0, 10)),
        start_with_wave: start_with_wave !== false
      };
      if (background_url) payload.background_url = background_url;
      if (voice_settings) payload.voice_settings = voice_settings;
      const r = await tavus('/videos', key, 'POST', payload);
      return json(res, r.ok ? 200 : r.status, r.data);
    }
    if (action === 'pal') {
      // the deployment being used inside Nexus, so the page can mirror its settings
      const r = await tavus('/deployments/de209a8d-edd3-4e63-ae29-bcc253309597', key);
      return json(res, r.ok ? 200 : r.status, r.data);
    }
    return json(res, 400, { error: 'unknown action', actions: ['replicas', 'voices', 'videos', 'video', 'create', 'pal'] });
  } catch (e) {
    return json(res, 502, { error: String((e && e.message) || e) });
  }
}

export const config = { maxDuration: 120 };
