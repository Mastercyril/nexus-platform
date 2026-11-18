// /api/game — Destiny's World Game Maker. QAI2 edits a versioned JSON "world spec" that the Unity WebGL build
// (destinys-world-unity.vercel.app) fetches at startup and on reload, so the game changes without a Unity rebuild.
//   GET  ?op=get[&v=N][&raw=1]   current (or version N) spec. Public read, CORS *, so the game can fetch it.
//   GET  ?op=versions             version list (newest first)
//   GET  ?op=schema               JSON schema + the short brief QAI2 is given
//   POST ?op=put      {spec}|{ops}, note        validate, then save as a new version
//   POST ?op=rollback {version}                  re-save an old version as the newest one (history is never deleted)
//   POST ?op=generate {instruction, deep, save}  QAI2 (Gemini fallback) returns ops/spec -> validate -> save
//   GET  ?op=cron                                server-side auto-build cycle. OFF unless GAME_AUTOBUILD_CRON=1, and
//                                                then only for CRON_SECRET / admin key. Not scheduled in vercel.json.
// Writes and the cron route require header x-game-key or body.key matching GAME_EDIT_KEY (constant-time).
// If GAME_EDIT_KEY is unset, those ops fail closed with 401. Reads (get, versions, schema) stay public.
// Storage: the Nexus store (Vercel Blob, failing over to private WordPress pages on the cinlt site when Blob is down).
export const config = { maxDuration: 300 };
import { backend, update } from './_lib/store.js';
import { complete, parseJsonLoose } from './_lib/llm.js';
import { guard, body, fail, isAdmin, safeEqual } from './_lib/http.js';
import { defaultSpec, normalizeSpec, validateSpec, applyOps, SCHEMA_BRIEF, buildJsonSchema } from './_lib/game-spec.js';

const ROOT = 'nexus/game/destiny';
const INDEX = `${ROOT}/index.json`;
const verPath = (v) => `${ROOT}/v/${v}.json`;
const MAX_LISTED = 200;
const now = () => new Date().toISOString();
const counts = (s) => ({ buildings: s.buildings.length, props: s.props.length, creatures: s.creatures.reduce((n, c) => n + c.count, 0), npcs: s.npcs.length, pickups: s.pickups.length, objectives: s.objectives.length });

export async function readIndex() {
  const cur = await backend().getJSON(INDEX);
  if (cur?.data?.spec) return cur.data;
  const spec = defaultSpec();
  return { current: 0, spec, versions: [{ v: 0, at: null, note: 'built-in default (not saved yet)', source: 'default', counts: counts(spec) }] };
}
export async function getVersion(v) {
  const idx = await readIndex();
  if (v === undefined || v === null || Number(v) === idx.current) return { version: idx.current, spec: idx.spec, meta: idx.versions.find((x) => x.v === idx.current) };
  if (Number(v) === 0) return { version: 0, spec: defaultSpec(), meta: { v: 0, source: 'default' } };
  const r = await backend().getJSON(verPath(Number(v)));
  if (!r) throw Object.assign(new Error('version not found: ' + v), { status: 404 });
  return { version: Number(v), spec: r.data.spec, meta: r.data.meta };
}
export async function saveVersion(spec, { note = '', source = 'manual', via, instruction } = {}) {
  const clean = normalizeSpec(spec);
  let saved;
  await update(INDEX, async (idx) => {
    const base = idx && idx.spec ? idx : { current: 0, versions: [] };
    const v = Math.max(0, ...base.versions.map((x) => x.v)) + 1;
    const meta = { v, at: now(), note: String(note).slice(0, 200), source, via: via || undefined, instruction: instruction ? String(instruction).slice(0, 300) : undefined, counts: counts(clean) };
    saved = { version: v, meta, spec: clean };
    return { current: v, spec: clean, updated: meta.at, versions: [meta, ...base.versions].slice(0, MAX_LISTED) };
  }, { init: null });
  // written after the index commit, so the version number is already unique (etag-checked)
  await backend().putJSON(verPath(saved.version), { meta: saved.meta, spec: clean }, {});
  return saved;
}

const SYSTEM = `You are QAI2 Game Maker for "Destiny's World: Lost Society in Time", a first-person Unity horror game by 13th Chamber LLC.
You change the game ONLY by editing its world spec. Reply with ONE JSON object and nothing else:
{"summary":"one sentence describing the change","ops":[...]}
ops: {"op":"set","path":"atmosphere.fogDensity","value":0.06} | {"op":"add","path":"props","value":{...} or [...]} | {"op":"update","path":"creatures","id":"x","value":{...}} | {"op":"remove","path":"props","id":"x"}.
Paths are dotted keys, max 3 levels (e.g. "atmosphere.grade.saturation", "player.walkSpeed", "props").
Only use the types listed in the schema. Give every new item a short unique snake_case id. Keep items inside the bounds and off the street centre line unless asked. Do not invent keys.
${SCHEMA_BRIEF}`;
const compact = (s) => JSON.stringify(s);

export async function generate({ instruction, deep = false, spec, history = [] }) {
  const t0 = Date.now(); const steps = [];
  let plan = '';
  if (deep) {
    const p = await complete([
      { role: 'system', content: 'You are QAI2 in deep Game Maker mode. Plan a focused, concrete level change for a Unity horror game world spec. 3 to 6 short bullet points: what to add/change, where (x,z), and why it is scarier or more fun. No JSON.\n' + SCHEMA_BRIEF },
      { role: 'user', content: `Current spec:\n${compact(spec).slice(0, 9000)}\n\nRequest: ${instruction}` },
    ], { timeoutMs: 45000, qai2TimeoutMs: 100000, maxTokens: 700 });
    plan = String(p.text || '').slice(0, 2000); steps.push({ step: 'plan', via: p.via, ms: p.ms });
  }
  const msgs = [
    { role: 'system', content: SYSTEM },
    ...history.slice(-4).map((h) => ({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content || '').slice(0, 600) })),
    { role: 'user', content: `Current spec:\n${compact(spec).slice(0, 12000)}\n\nRequest: ${instruction}${plan ? '\n\nPlan to implement:\n' + plan : ''}\n\nReturn the JSON object now.` },
  ];
  const r = await complete(msgs, { json: true, timeoutMs: 45000, qai2TimeoutMs: 110000, maxTokens: 2500 });
  steps.push({ step: 'generate', via: r.via, ms: r.ms });
  const data = r.data || parseJsonLoose(r.text) || {};
  let next; let applied = []; let rejected = [];
  if (data.spec && typeof data.spec === 'object') { next = data.spec; applied = ['full spec']; }
  else { const a = applyOps(spec, data.ops || (Array.isArray(data) ? data : [])); next = a.spec; applied = a.applied; rejected = a.rejected; }
  const check = validateSpec(next);
  return { summary: String(data.summary || '').slice(0, 300), plan, applied, rejected, check, via: r.via, model: r.model, steps, ms: Date.now() - t0 };
}

const AUTO_GOALS = [
  'Make the street feel more abandoned: add debris, barricades and a wrecked car cluster in one area that has none yet.',
  'Add a new story pickup (fragment or note) with a short eerie text, and an objective that requires it.',
  'Add one decaying gothic or asylum building with a few lit windows, plus flickering lamps near it.',
  'Add a small group of gaunt creatures with a patrol route in a dark area, balanced so the player can still escape.',
  'Add a survivor NPC with 2-3 lines of dialogue that hint at the Ancient One, placed near a light.',
  'Tune the atmosphere: teal-green grade, fog and rain for maximum dread while keeping the street readable.',
];
export const autoGoal = (cycle, goal) => (goal ? `${goal} (cycle ${cycle + 1}: pick ONE focused improvement not already in the spec)` : AUTO_GOALS[cycle % AUTO_GOALS.length]);

const WRITE_OPS = new Set(['put', 'generate', 'rollback', 'cron']);

function presentedEditKey(req, b) {
  const raw = req.headers?.['x-game-key'];
  const header = typeof raw === 'string' ? raw : (Array.isArray(raw) && typeof raw[0] === 'string' ? raw[0] : '');
  const fromBody = b && typeof b.key === 'string' ? b.key : '';
  return { header, fromBody };
}

// Fail closed when GAME_EDIT_KEY is unset. Both presentations are hashed and compared in constant time.
function editKeyOk(req, b) {
  const expected = process.env.GAME_EDIT_KEY;
  if (typeof expected !== 'string' || expected.length === 0) return false;
  const { header, fromBody } = presentedEditKey(req, b);
  const headerOk = safeEqual(header, expected);
  const bodyOk = safeEqual(fromBody, expected);
  return headerOk || bodyOk;
}

function locked(res) {
  return res.status(401).json({ ok: false, error: 'Locked: enter editor key' });
}

export default async function handler(req, res) {
  const op = req.query?.op || 'get';
  if (op === 'get' && (req.method === 'GET' || req.method === 'OPTIONS')) {
    // public read for the game build (any origin; no credentials)
    res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(204).end();
    try { const r = await getVersion(req.query.v); return res.status(200).json(req.query.raw === '1' ? r.spec : { ok: true, version: r.version, meta: r.meta, spec: r.spec }); }
    catch (e) { return fail(res, e); }
  }
  if (guard(req, res, { methods: 'GET, POST, OPTIONS' })) return;
  try {
    if (op === 'versions') { const idx = await readIndex(); return res.status(200).json({ ok: true, current: idx.current, versions: idx.versions, store: backend().kind }); }
    if (op === 'schema') return res.status(200).json({ ok: true, schema: buildJsonSchema(), brief: SCHEMA_BRIEF });
    let b = {};
    if (WRITE_OPS.has(op)) {
      if (req.method === 'POST') {
        try { b = body(req); }
        catch (e) {
          if (!editKeyOk(req, {})) return locked(res);
          return fail(res, e);
        }
      }
      if (!editKeyOk(req, b)) return locked(res);
    }
    if (op === 'cron') {
      if (process.env.GAME_AUTOBUILD_CRON !== '1') return res.status(200).json({ ok: true, skipped: 'GAME_AUTOBUILD_CRON is not 1 (disabled by default)' });
      if (!isAdmin(req)) return res.status(401).json({ ok: false, error: 'admin key required' });
      const idx = await readIndex(); const cyc = idx.versions.filter((v) => v.source === 'cron').length;
      const g = await generate({ instruction: autoGoal(cyc, process.env.GAME_AUTOBUILD_GOAL), deep: true, spec: idx.spec });
      if (!g.check.ok && !g.applied.length) return res.status(200).json({ ok: false, ...g });
      const saved = await saveVersion(g.check.spec, { note: g.summary || 'cron auto-build', source: 'cron', via: g.via });
      return res.status(200).json({ ok: true, version: saved.version, summary: g.summary, via: g.via });
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use POST for ' + op });
    if (op === 'put') {
      let spec = b.spec;
      if (!spec && Array.isArray(b.ops)) spec = applyOps((await readIndex()).spec, b.ops).spec;
      const check = validateSpec(spec);
      if (!check.ok && !b.force) return res.status(400).json({ ok: false, errors: check.errors, warnings: check.warnings });
      const saved = await saveVersion(check.spec, { note: b.note, source: String(b.source || 'manual').slice(0, 20) });
      return res.status(200).json({ ok: true, version: saved.version, meta: saved.meta, warnings: check.warnings, spec: saved.spec });
    }
    if (op === 'rollback') {
      const v = Number(b.version);
      if (!Number.isInteger(v) || v < 0) return res.status(400).json({ ok: false, error: 'version (integer) required' });
      const old = await getVersion(v);
      const saved = await saveVersion(old.spec, { note: `rollback to v${v}`, source: 'rollback' });
      return res.status(200).json({ ok: true, version: saved.version, from: v, spec: saved.spec });
    }
    if (op === 'generate') {
      const instruction = String(b.instruction || '').trim().slice(0, 1500) || (b.auto ? autoGoal(Number(b.cycle) || 0, b.goal) : '');
      if (!instruction) return res.status(400).json({ ok: false, error: 'instruction required' });
      const idx = await readIndex();
      const g = await generate({ instruction, deep: !!b.deep, spec: idx.spec, history: Array.isArray(b.history) ? b.history : [] });
      const changed = JSON.stringify(g.check.spec) !== JSON.stringify(normalizeSpec(idx.spec));
      const out = { ok: true, instruction, summary: g.summary, plan: g.plan, applied: g.applied, rejected: g.rejected, errors: g.check.errors, warnings: g.check.warnings, via: g.via, model: g.model, steps: g.steps, ms: g.ms, changed };
      if (b.save === false || !changed) return res.status(200).json({ ...out, saved: false, spec: g.check.spec });
      const saved = await saveVersion(g.check.spec, { note: g.summary || instruction.slice(0, 120), source: b.auto ? 'auto' : 'chat', via: g.via, instruction });
      return res.status(200).json({ ...out, saved: true, version: saved.version, spec: saved.spec });
    }
    return res.status(400).json({ ok: false, error: 'unknown op', ops: ['get', 'versions', 'schema', 'put', 'rollback', 'generate', 'cron'] });
  } catch (e) { return fail(res, e); }
}
