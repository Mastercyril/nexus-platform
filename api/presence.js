// Nexus · face to face. Issues a live video room for the in-page face panel.
// Configure TAVUS_API_KEY and TAVUS_REPLICA_ID in the deployment env. Unset means
// the panel stays closed and says so; nothing third-party is named in the browser.
export const config = { maxDuration: 60 };

function json(res, status, body) {
  res.status(status).setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const key = process.env.TAVUS_API_KEY;
  const replica = process.env.TAVUS_REPLICA_ID;
  const persona = process.env.TAVUS_PERSONA_ID;
  if (!key || !replica) return json(res, 503, { configured: false, reason: 'face to face is not configured' });
  try {
    const r = await fetch('https://tavusapi.com/v2/conversations', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key },
      body: JSON.stringify({
        replica_id: replica,
        ...(persona ? { persona_id: persona } : {}),
        conversation_name: 'Nexus ' + new Date().toISOString().slice(0, 16),
        properties: { max_call_duration: 600, participant_left_timeout: 20 }
      })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.conversation_url) return json(res, 502, { configured: true, error: d.message || d.error || ('HTTP ' + r.status) });
    return json(res, 200, { configured: true, conversation_url: d.conversation_url });
  } catch (e) {
    return json(res, 502, { configured: true, error: String(e.message || e) });
  }
}
