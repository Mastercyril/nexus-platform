/* Memory bank API
 * One job only: store memories, rank the right ones back out, and answer
 * questions strictly from what is on file. Uses the same memory library as
 * QAI2, so the bank and the assistant share one record.
 */
import { writeMemory, loadMemories, recallMemories, deprecateWeak, effectiveStrength, isSameMemory, RECALL_DEFAULTS } from './_lib/memory.js';
import { generate, hasKey } from './_lib/gemini.js';
import crypto from 'node:crypto';

/* Private by default: every call needs the bank passphrase.
 * Only its hash lives here; the phrase itself is never stored in the repo. */
const KEY_HASH = process.env.MEMORY_BANK_HASH || '37c78c4bedbb92ea19c7405a8bea8b8adee1006f5a1d9c128d0ef7f606057c88';
function unlocked(req, q, body) {
  const given = String((q && q.key) || (body && body.key) || req.headers['x-bank-key'] || '');
  if (!given) return false;
  if (process.env.MEMORY_BANK_KEY && given === process.env.MEMORY_BANK_KEY) return true;
  return crypto.createHash('sha256').update(given).digest('hex') === KEY_HASH;
}

const USER = process.env.NEXUS_MEM_USER || 'qai2';
const SCOPE_RULE = 'Records in a bank are about one person only: the holder of that code. Never mix in facts about other people, and never carry one bank into another.';
const BANK_SYS = `You are the memory bank engine. Your only job is storage and recall.
Answer ONLY from the memory records supplied in the request. If the records do not contain the answer, say "Not on file." in one line and stop.
Never use outside knowledge, never guess, never fill gaps. When you use a record, name its topic in parentheses.
Keep answers short and factual.
${SCOPE_RULE}`;

const GAME_SYS = `You are the lead of the 13th Chamber game studio: a real, shipping game designer and engineer.
You work in Unity (C#) as the primary engine and Unreal (C++ and Blueprints) as the advanced engine, and you must be concrete in both.
Rules:
- Name the engine when it matters. If a job is Unity-first, say what Unreal would need if ported, in two lines at most.
- Give real code: complete, runnable Unity C# MonoBehaviours or Unreal C++ classes, and say which Blueprint calls which function.
- Always state scope honestly: what a first playable needs, what is not built yet, and what a player can actually do today.
- Never invent shipped features, player counts, revenue or store listings.
When asked for a studio spec, return one JSON object and nothing else, with keys: title, pitch, genre, players, engine_primary, engine_advanced, core_loop[], mechanics[], scenes[], art_direction, audio, controls{input:action}, first_playable{scope,assets,scripts[],done_when}, port_to_unreal{differences[],effort}.`;

const MEM_WRITER = `You maintain one person's memory bank. Read the exchange and return ONLY a JSON array (max 3 items, [] if nothing durable).
Each item: {"kind":"fact|preference|project|episode","topic":"short label","summary":"one sentence, third person\n","importance":"low|medium|high|critical"}
Store only what is durable and about the person in the conversation: their name, what they work on, preferences, decisions, open threads.
Never store passwords, keys, card numbers, addresses, health details or anything about third parties. Never store small talk.
If the person asked a question and got an answer, store the resolved fact only if it is about them. Return JSON only, no prose.`;

function json(res, code, obj) { res.status(code).setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); }

/* Two stores back each other up. The person's code bank is primary;
 * the assistant's own bank is the second copy for the owner only, because
 * one person's bank must never be readable through another person's code. */
function mergeRecords(primary, extra) {
  const out = primary.map((m) => ({ ...shape(m), from: 'person' }));
  for (const [label, list] of extra) {
    for (const m of list) {
      const dup = out.some((p) => isSameMemory(p.summary || '', m.summary || ''));
      if (!dup) out.push({ ...shape(m), from: label });
    }
  }
  return out;
}

function shape(m, now = Date.now()) {
  return {
    id: m.id, kind: m.kind || 'memory', topic: m.topic || '', summary: m.summary || '',
    details: m.details || '', importance: m.importance || 'medium', tags: m.tags || [],
    next_actions: m.next_actions || [], created: m.created || m.ts || null,
    strength: Number(effectiveStrength(m, now).toFixed(3))
  };
}

export default async function handler(req, res) {
  const q = req.query || {};
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  const master = unlocked(req, q, body);
  const code = String((q.code || body.code || req.headers['x-person-code'] || '')).trim();
  const op = String(q.op || body.op || 'list');
  if (op === 'whois') {
    if (!code) return json(res, 200, { ok: true, known: false, code: '', note: 'no code yet' });
    const scope = 'person:' + crypto.createHash('sha256').update(code).digest('hex').slice(0, 20);
    const items = await loadMemories(scope, 500);
    return json(res, 200, { ok: true, known: items.length > 0, count: items.length, scope });
  }
  if (!code && !master) return json(res, 401, { ok: false, error: 'locked', needs_code: true });
  const person = code ? 'person:' + crypto.createHash('sha256').update(code).digest('hex').slice(0, 20) : null;
  const user = String(q.user || body.user || person || USER);
  /* Two copies, different scopes, so one bad read cannot lose a memory.
   * The backup scope is separate from every other person's bank. */
  const backupScope = person ? 'backup:' + person : 'backup:' + USER;
  if (op === 'capture') {
    const turn = String(body.turn || q.turn || '').slice(0, 4000);
    if (!turn) return json(res, 400, { ok: false, error: 'turn required' });
    if (!hasKey()) return json(res, 200, { ok: true, stored: 0, note: 'writer offline' });
    let items = [];
    try {
      const out = await generate([{ role: 'system', content: MEM_WRITER + '\n' + SCOPE_RULE }, { role: 'user', content: turn }], { maxTokens: 500, timeoutMs: 30000 });
      const raw = ((out && (out.text || out.content)) || '').replace(/^```json\s*|\s*```$/g, '').trim();
      const arr = JSON.parse(raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1));
      items = Array.isArray(arr) ? arr.slice(0, 3) : [];
    } catch (e) { return json(res, 200, { ok: true, stored: 0, note: 'nothing worth keeping' }); }
    let stored = 0;
    for (const it of items) {
      if (!it || !it.summary) continue;
      await writeMemory(user, {
        source: 'conversation', kind: it.kind || 'fact', topic: String(it.topic || 'note').slice(0, 80),
        summary: String(it.summary).slice(0, 600), importance: it.importance || 'medium', tags: ['auto']
      });
      stored++;
    }
    let mirrored = 0;
    for (const it of items) {
      if (!it || !it.summary) continue;
      try {
        await writeMemory(backupScope, { source: 'conversation-mirror', kind: it.kind || 'fact', topic: String(it.topic || 'note').slice(0, 80), summary: String(it.summary).slice(0, 600), importance: it.importance || 'medium', tags: ['auto', 'mirror'] });
        mirrored++;
      } catch (e) { }
    }
    return json(res, 200, { ok: true, stored, mirrored });
  }

  if (op === 'brief') {
    const reads = [
      ['person', user],
      ['backup', backupScope]
    ];
    if (!person && master) reads.push(['assistant', USER]);
    let items = [];
    let extras = [];
    for (let i = 0; i < reads.length; i++) {
      let got = [];
      try { got = await loadMemories(reads[i][1], 200); } catch (e) { got = []; }
      if (i === 0) items = got; else extras.push([reads[i][0], got]);
    }
    const merged = mergeRecords(items, extras);
    const count = merged.length;
    if (!count) return json(res, 200, { ok: true, text: '', count: 0, redundant: true });
    items = merged;
    if (op === 'brief') { /* fall through to ranking below */ }
    let top = recallMemories(items.map((m) => ({ ...m, summary: m.summary })), String(q.q || body.q || 'who is this person and what matters to them'), { k: 8 }).items || [];
    if (!top.length) top = items.slice().sort((x, y) => (y.strength || 0) - (x.strength || 0)).slice(0, 8);
    const text = top.map((m) => `- ${m.topic}: ${m.summary}`).join('\n');
    return json(res, 200, { ok: true, text, count, used: top.length, redundant: true, stores: { person: items.filter((m) => m.from === 'person').length, backup: items.filter((m) => m.from === 'backup').length, assistant: items.filter((m) => m.from === 'assistant').length } });
  }

  try {
    if (op === 'stats') {
      const items = await loadMemories(user, 500);
      const by = {};
      for (const m of items) by[m.kind || 'memory'] = (by[m.kind || 'memory'] || 0) + 1;
      const strengths = items.map((m) => effectiveStrength(m));
      return json(res, 200, {
        ok: true, user, person: !!person, bank: person ? 'this person only' : 'shared with QAI2', store: 'managed',
        count: items.length, by_kind: by,
        strong: strengths.filter((s) => s >= 0.6).length,
        fading: strengths.filter((s) => s < 0.25).length,
        average_strength: strengths.length ? Number((strengths.reduce((a, b) => a + b, 0) / strengths.length).toFixed(3)) : 0,
        newest: items.slice(0, 3).map((m) => shape(m))
      });
    }

    if (op === 'add') {
      const summary = String(body.summary || '').trim();
      if (!summary) return json(res, 400, { ok: false, error: 'summary required' });
      const out = await writeMemory(user, {
        source: person ? 'person-bank' : 'nexus-chat',
        kind: body.kind || 'memory', topic: String(body.topic || 'note').slice(0, 80),
        summary: summary.slice(0, 600), details: String(body.details || '').slice(0, 2000),
        importance: body.importance || 'medium',
        tags: Array.isArray(body.tags) ? body.tags.slice(0, 8) : String(body.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 8)
      });
      return json(res, 200, { ok: true, written: (out && (out.written || out.ids)) || out, user });
    }

    if (op === 'cleanup') {
      const out = await deprecateWeak(user);
      return json(res, 200, { ok: true, cleanup: out, user });
    }

    const items = await loadMemories(user, RECALL_DEFAULTS.candidates);
    const text = String(q.q || body.q || '').trim();

    if (op === 'recall') {
      if (!text) return json(res, 400, { ok: false, error: 'q required' });
      const ranked = recallMemories(items, text, { k: Number(q.k || 8) });
      const used = (ranked.items || ranked || []).map((m) => shape(m));
      if (!used.length) return json(res, 200, { ok: true, answer: 'Not on file.', used: [], gate: ranked.gate || null });
      if (!hasKey()) return json(res, 200, { ok: true, answer: 'Not on file.', used, note: 'recall engine offline, records returned raw' });
      const prompt = 'MEMORY RECORDS:\n' + used.map((m, i) => `[${i + 1}] (${m.topic} · ${m.kind} · ${m.importance}) ${m.summary}${m.details ? ' — ' + m.details : ''}`).join('\n') +
        '\n\nQUESTION: ' + text;
      let answer = 'Not on file.';
      try {
        const out = await generate([{ role: 'system', content: BANK_SYS }, { role: 'user', content: prompt }], { maxTokens: 600, timeoutMs: 40000 });
        answer = ((out && (out.text || out.content)) || '').trim() || 'Not on file.';
      } catch (e) { answer = 'Recall engine error: ' + String(e.message || e).slice(0, 120); }
      return json(res, 200, { ok: true, answer, used, gate: ranked.gate || null });
    }

    // list
    let list = items.map((m) => shape(m));
    if (text) {
      const t = text.toLowerCase();
      list = list.filter((m) => (m.topic + ' ' + m.summary + ' ' + m.details + ' ' + (m.tags || []).join(' ')).toLowerCase().includes(t));
    }
    const sort = String(q.sort || 'strength');
    list.sort(sort === 'new' ? (a, b) => String(b.created).localeCompare(String(a.created)) : (a, b) => b.strength - a.strength);
    return json(res, 200, { ok: true, user, count: list.length, memories: list.slice(0, Number(q.limit || 200)) });
  } catch (e) {
    return json(res, 500, { ok: false, error: String(e.message || e) });
  }
}

export const config = { maxDuration: 60 };
