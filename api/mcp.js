// /api/mcp — Nexus as an MCP server (tools: nexus_chat, memory_save, memory_search, sync_pull, sync_push, feed_digest).
// Auth: NEXUS_API_KEY via x-nexus-key, Authorization: Bearer, or ?key= (for clients that only take a URL).
// Transports:
//  * Legacy HTTP+SSE (2024-11-05): GET /api/mcp/sse (or GET /api/mcp with Accept: text/event-stream) opens the stream and
//    sends `event: endpoint` -> POST JSON-RPC to that URL (?sessionId=...) -> 202, the response arrives on the stream as
//    `event: message`. Vercel caps a function at maxDuration, so the stream closes itself after ~290 s (clients reconnect).
//    Delivery: in-process when the POST lands on the same instance (Fluid compute), else through a small queue in the store.
//  * Streamable HTTP (2025-03-26+): POST /api/mcp without sessionId -> JSON response (or SSE if the client only accepts it).
export const config = { maxDuration: 300 };
import crypto from 'node:crypto';
import { apiKeyOk, presentedKey, validUser, normalizeUser } from './_lib/http.js';
import { backend, getPage, listRecords, kvGet } from './_lib/store.js';
import { rankMemories, effectiveStrength } from './_lib/memory.js';
import { pull, push, validSource } from './_lib/sync.js';
import { FEEDS, REGIONS } from './_lib/feeds.js';
import { breakerState } from './_lib/llm.js';

const SERVER = { name: 'nexus-qai2', version: '18.0.0' };
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const STREAM_MS = 290000;
const DEFAULT_USER = 'user-lead-joseph';
const qPath = (sid) => `nexus/mcp/${sid}.json`;
const local = new Map(); // sessionId -> (msg) => void  (open SSE streams on this instance)

const userArg = { type: 'string', description: 'Optional Nexus user id. Defaults to user-lead-joseph. "_" and other characters outside [a-z0-9-] are normalized to "-". A value with spaces or longer than 64 characters is ignored and the default is used.' };
export const TOOLS = [
  { name: 'nexus_chat', description: 'Ask Nexus (Modal QAI2, then Gemini fallback, with memory recall, loop guard and learning). Returns the reply.',
    inputSchema: { type: 'object', properties: { prompt: { type: 'string' }, user: userArg, history: { type: 'array', description: 'optional earlier turns [{role, content}]', items: { type: 'object' } }, source: { type: 'string', description: 'client tag, e.g. android' } }, required: ['prompt'] } },
  { name: 'memory_save', description: 'Save a memory for a user (deduped and merged with near-identical memories).',
    inputSchema: { type: 'object', properties: { user: userArg, summary: { type: 'string' }, topic: { type: 'string' }, kind: { type: 'string', enum: ['memory', 'fact', 'preference', 'project', 'episode'] }, importance: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] }, tags: { type: 'array', items: { type: 'string' } }, source: { type: 'string' } }, required: ['summary'] } },
  { name: 'memory_search', description: 'Search a user\'s memories (ranked by relevance, importance, strength and recency).',
    inputSchema: { type: 'object', properties: { user: userArg, query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 20 } }, required: ['query'] } },
  { name: 'sync_pull', description: 'Pull memories and skills changed after `since` (ISO time). Omit since for everything.',
    inputSchema: { type: 'object', properties: { user: userArg, since: { type: 'string' } } } },
  { name: 'sync_push', description: 'Push memories and skills from a client (tagged with source).',
    inputSchema: { type: 'object', properties: { user: userArg, source: { type: 'string' }, memories: { type: 'array', items: { type: 'object' } }, skills: { type: 'array', items: { type: 'object' } } } } },
  { name: 'feed_digest', description: 'Digest of the Nexus data feed runner: evolution, latest dreams, research, vitals, model health and the feed graph.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 10 } } } },
];

const text = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] });
// user is optional. Spaces or a raw length over 64 means this is not an id (a name or a blob of text) — use the default
// instead of rejecting or truncating. Other values are normalized (user_lead_joseph -> user-lead-joseph).
function resolveUser(u) {
  if (u == null || u === '') return DEFAULT_USER;
  if (typeof u !== 'string' || /\s/.test(u) || u.length > 64) return DEFAULT_USER;
  const id = normalizeUser(u);
  if (!validUser(id)) throw Object.assign(new Error('user must be 3-64 chars [a-z0-9-]'), { tool: true });
  return id;
}

export async function callTool(name, a = {}) {
  if (name === 'nexus_chat') {
    const prompt = String(a.prompt || '').slice(0, 8000); if (!prompt.trim()) throw Object.assign(new Error('prompt required'), { tool: true });
    const user = resolveUser(a.user); const src = validSource(a.source) ? a.source : 'mcp';
    const hist = Array.isArray(a.history) ? a.history.slice(-14) : [];
    const { chatTurn } = await import('./runner.js');
    const r = await chatTurn(user, [...hist, { role: 'user', content: prompt }], { source: src });
    return { content: [{ type: 'text', text: r.reply }, { type: 'text', text: JSON.stringify({ model: r.model, engine: r.engine, via: r.via, ms: r.ms, mind: r.mind, sroute: r.sroute, recalled: r.recalled, identity: r.identity, memory_protocol: r.memory_protocol, loop_broken: r.loop_broken, regenerated: r.regenerated }) }] };
  }
  if (name === 'memory_save') {
    const user = resolveUser(a.user); const src = validSource(a.source) ? a.source : 'mcp';
    const out = await push(user, src, { memories: [{ summary: a.summary, topic: a.topic, kind: a.kind, importance: a.importance, tags: a.tags }] });
    if (!out.memories.length) throw Object.assign(new Error('not saved: ' + (out.rejected[0]?.reason || 'invalid')), { tool: true });
    return text({ saved: out.memories[0] });
  }
  if (name === 'memory_search') {
    const user = resolveUser(a.user); const k = Math.min(20, Math.max(1, parseInt(a.limit, 10) || 6));
    const items = rankMemories(await listRecords('memory', { user, limit: 200 }), String(a.query || ''), k, { gate: false }); // explicit search: ranked, not gated
    return text({ items: items.map((m) => ({ id: m.id, topic: m.topic, summary: m.summary, importance: m.importance, source: m.source, strength: +effectiveStrength(m).toFixed(3), ts: m.ts })) });
  }
  if (name === 'sync_pull') { const user = resolveUser(a.user); if (a.since && isNaN(Date.parse(a.since))) throw Object.assign(new Error('since must be ISO'), { tool: true }); const data = await pull(user, a.since); return text({ now: new Date().toISOString(), ...data }); }
  if (name === 'sync_push') {
    const user = resolveUser(a.user); const src = String(a.source || 'mcp').toLowerCase(); if (!validSource(src)) throw Object.assign(new Error('bad source'), { tool: true });
    const pushed = await push(user, src, { memories: Array.isArray(a.memories) ? a.memories : [], skills: Array.isArray(a.skills) ? a.skills : [] }); return text({ now: new Date().toISOString(), pushed });
  }
  if (name === 'feed_digest') {
    const n = Math.min(10, Math.max(1, parseInt(a.limit, 10) || 3));
    const [evo, ctl, dreams, research, vitals, breaker, cycle] = await Promise.all([getPage(REGIONS.evolution.page), getPage(REGIONS.control.page), listRecords('dreams', { limit: n }), listRecords('research', { limit: n }), listRecords('vitals', { limit: n }), breakerState(), kvGet('last-cycle', null)]);
    const e = evo.state || {};
    return text({ evolution: { generation: e.generation, fitness: e.fitness_score, last: (e.recent || []).slice(-1)[0]?.description },
      control: { last_run: ctl.state?.last_run || ctl.state?.updated, backoff: ctl.state?.backoff },
      dreams: dreams.map((d) => ({ ts: d.ts, summary: String(d.content || d.summary || '').slice(0, 400) })), research: research.map((r) => ({ ts: r.ts, topic: r.topic, summary: r.summary })),
      vitals: vitals.map((v) => ({ ts: v.ts, kind: v.kind, mind: v.mind, via: v.via, ms: v.ms })), modal_breaker: breaker, last_cycle: cycle,
      feeds: FEEDS.map((f) => `${f.from} -> ${f.to} [${f.trigger}]: ${f.what}`) });
  }
  throw Object.assign(new Error('unknown tool: ' + name), { code: -32602 });
}

export async function handleRpc(msg) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return msg && 'id' in msg ? { jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32600, message: 'invalid request' } } : null;
  const isNote = !('id' in msg) || (msg.id === null && msg.method.startsWith('notifications/'));
  const ok = (result) => (isNote ? null : { jsonrpc: '2.0', id: msg.id, result }); const err = (code, message) => (isNote ? null : { jsonrpc: '2.0', id: msg.id, error: { code, message } });
  try {
    switch (msg.method) {
      case 'initialize': { const v = msg.params?.protocolVersion; return ok({ protocolVersion: PROTOCOLS.includes(v) ? v : '2024-11-05', capabilities: { tools: { listChanged: false } }, serverInfo: SERVER,
        instructions: 'Nexus foundation AI (13th Chamber). Use nexus_chat to talk to QAI2; memory_* and sync_* share memories with the NexusApp.' }); }
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: TOOLS });
      case 'tools/call': {
        try { return ok(await callTool(msg.params?.name, msg.params?.arguments || {})); }
        catch (e) { if (e.code === -32602) return err(-32602, e.message); return ok({ content: [{ type: 'text', text: 'Error: ' + String(e.message || e).slice(0, 500) }], isError: true }); }
      }
      case 'resources/list': return ok({ resources: [] });
      case 'prompts/list': return ok({ prompts: [] });
      default: if (isNote || msg.method.startsWith('notifications/')) return null; return err(-32601, 'method not found: ' + msg.method);
    }
  } catch (e) { return err(-32603, String(e.message || e).slice(0, 300)); }
}

function readBody(req) {
  if (req.body !== undefined && req.body !== null && typeof req.body !== 'string' && !Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) return Promise.resolve(JSON.parse(String(req.body) || 'null'));
  return new Promise((resolve, reject) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { resolve(JSON.parse(d || 'null')); } catch (e) { reject(e); } }); req.on('error', reject); });
}
const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`);

async function openStream(req, res) {
  const sid = crypto.randomUUID();
  await backend().putJSON(qPath(sid), { created: Date.now(), msgs: [] });
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'Access-Control-Allow-Origin': '*' });
  res.flushHeaders?.();
  const k = req.query?.key ? '&key=' + encodeURIComponent(String(req.query.key)) : '';
  sse(res, 'endpoint', `/api/mcp?sessionId=${sid}${k}`);
  const queue = []; let wake = null;
  let closed = false; const onClose = () => { closed = true; wake?.(); };
  req.on('close', onClose); res.on('close', onClose); res.on('error', onClose);
  local.set(sid, (m) => { queue.push(m); wake?.(); });
  const t0 = Date.now(); let lastPing = Date.now(), lastActive = Date.now(), lastPoll = 0;
  try {
    while (!closed && Date.now() - t0 < STREAM_MS) {
      while (queue.length) { sse(res, 'message', queue.shift()); lastActive = Date.now(); }
      const idle = Date.now() - lastActive; const pollEvery = idle < 20000 ? 500 : idle < 60000 ? 1500 : 3000;
      if (Date.now() - lastPoll >= pollEvery) { // cross-instance queue
        lastPoll = Date.now();
        const cur = await backend().getJSON(qPath(sid)).catch(() => null);
        if (cur?.data?.msgs?.length) {
          const n = cur.data.msgs.length;
          try { await backend().putJSON(qPath(sid), { ...cur.data, msgs: [] }, { ifMatch: cur.etag }); for (const m of cur.data.msgs.slice(0, n)) sse(res, 'message', m); lastActive = Date.now(); } catch { /* retry next poll */ }
        }
      }
      if (Date.now() - lastPing > 15000) { res.write(': ping\n\n'); lastPing = Date.now(); }
      await new Promise((r) => { const t = setTimeout(r, 250); wake = () => { clearTimeout(t); r(); }; }); wake = null;
    }
  } finally { local.delete(sid); await backend().del(qPath(sid)).catch(() => {}); if (!res.writableEnded) res.end(); }
}

async function deliver(sid, msgs) {
  const fn = local.get(sid); if (fn) { msgs.forEach(fn); return true; }
  for (let i = 0; i < 6; i++) {
    const cur = await backend().getJSON(qPath(sid)); if (!cur) return false;
    try { await backend().putJSON(qPath(sid), { ...cur.data, msgs: [...(cur.data.msgs || []), ...msgs].slice(-100) }, { ifMatch: cur.etag }); return true; }
    catch (e) { if (!e.conflict) throw e; await new Promise((r) => setTimeout(r, 50 + Math.random() * 150)); }
  }
  throw new Error('session queue busy');
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, x-nexus-key, Authorization, Mcp-Session-Id, Mcp-Protocol-Version');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!apiKeyOk(req)) return res.status(401).json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'unauthorized: NEXUS_API_KEY required (x-nexus-key, Bearer, or ?key=)' } });
  const accept = String(req.headers.accept || '');
  if (req.method === 'GET') {
    // a streamable-HTTP client opening its optional standalone stream sends Mcp-Session-Id: no server push here -> 405 (spec-allowed)
    if (req.query?.transport !== 'sse' && req.headers['mcp-session-id']) return res.status(405).json({ error: 'no standalone SSE stream; use POST' });
    if (req.query?.transport === 'sse' || accept.includes('text/event-stream')) return openStream(req, res);
    return res.status(200).json({ ok: true, server: SERVER, transports: { sse: '/api/mcp/sse', streamable_http: '/api/mcp' }, tools: TOOLS.map((t) => t.name) });
  }
  if (req.method === 'DELETE') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });
  let payload; try { payload = await readBody(req); } catch { return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); }
  const batch = Array.isArray(payload);
  if (batch && !payload.length) return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'empty batch' } });
  const msgs = batch ? payload : [payload];
  const sid = req.query?.sessionId;
  if (sid) { // legacy SSE transport: answer on the stream
    if (!/^[0-9a-f-]{36}$/.test(String(sid))) return res.status(400).json({ error: 'bad sessionId' });
    if (!local.has(sid) && !(await backend().getJSON(qPath(sid)))) return res.status(404).json({ error: 'unknown or expired session; reconnect to /api/mcp/sse' });
    const out = (await Promise.all(msgs.map(handleRpc))).filter(Boolean);
    if (out.length && !(await deliver(sid, out))) return res.status(410).json({ error: 'session closed; reconnect to /api/mcp/sse' });
    return res.status(202).end('Accepted');
  }
  // streamable HTTP (stateless)
  const out = (await Promise.all(msgs.map(handleRpc))).filter(Boolean);
  if (!out.length) return res.status(202).end();
  if (msgs.some((m) => m?.method === 'initialize')) res.setHeader('Mcp-Session-Id', crypto.randomUUID());
  const body = batch ? out : out[0];
  if (accept.includes('text/event-stream') && !accept.includes('application/json')) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); sse(res, 'message', body); return res.end(); }
  return res.status(200).json(body);
}
export const _local = local; export { presentedKey };
