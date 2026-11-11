// /api/runner — the QAI data feed runner. QAI2 (Modal) reads each brain region (function page state), processes it and
// writes results into the regions it feeds (graph in _lib/feeds.js). Backup: Vercel AI Gateway when Modal is down.
// State lives in a private Vercel Blob store; WordPress mirror is optional (WPCOM_TOKEN) or via GET ?export=1.
//
// Chat path:   POST ?op=context {user,text} -> {system, mind, recalled, avoid}   (learns from the follow-up signal)
//              POST ?op=ingest  {user, mind, turn:{user,assistant}, via, ms}     (memories + log + session)
//              POST ?op=chat    {user, messages}  all-in-one (anti-loop regenerate, learning, memories)
//              POST ?op=feedback {user, rating:1|-1}  thumbs up/down for the last reply
// Onboarding:  POST ?op=onboard {user, consent:true, answers}
// Research:    POST ?op=research {topic, summary, details, source, ceiling}
// Admin (x-nexus-key or cron Bearer CRON_SECRET):
//              GET ?op=cycle | POST ?op=command {cmd: evolve|dream|vitals|qfabric.init|bench|deprecate|export state.json}
//              POST ?op=approve {index} | GET ?op=state | GET ?export=1 | GET|POST ?op=bench
export const config = { maxDuration: 300 };

import crypto from 'node:crypto';
import { getPage, updatePage, createRecord, listRecords, acquireLock, releaseLock, kvGet, kvUpdate, exportAll, storeKind, backend, sha256 } from './_lib/store.js';
import { complete, breakerState, warmQai2, QAI2_TIMEOUT_MS } from './_lib/llm.js';
import { recallStorage, storageStatus } from './_lib/cinlt.js';
import { blobHealth, blobDown } from './_lib/store.js';
import { ESCORT_SCORE, needsEscort } from './_lib/reasoning.js';
import { writeMemory, recallMemories, recallRules, loadMemories, backupPending, normalizeMemory, reinforce, deprecateWeak } from './_lib/memory.js';
import { resolveIdentity, recallNotebook, rememberSession, appendExchange, MEMORY_PROTOCOL } from './_lib/notebook.js';
import { implicitReward, applyWeight, blendFitness } from './_lib/learn.js';
import { BENCHMARK_PROMPTS, basicScore } from './_lib/bench.js';
import { REGIONS, FEEDS } from './_lib/feeds.js';
import { guard, validUser, normalizeUser, body, fail } from './_lib/http.js';
import { sroute, systemPrompt as v18Prompt, triggeredSkills } from './_lib/gemini.js';
import { listSkills } from './_lib/skills.js';

const st = async (region) => (await getPage(REGIONS[region].page)).state;
const upd = (region, fn) => updatePage(REGIONS[region].page, fn);
const keep = (arr, n) => (arr || []).slice(-n);
const now = () => new Date().toISOString();
export const LIMITS = { evolvePerRun: 1, codexAdditionsPerRun: 2, codexPendingMax: 20, evolveMinGapMs: 10 * 60e3, cycleBudgetMs: 220000, lockTtlMs: 280000, backoffBaseMs: 5 * 60e3, backoffMaxMs: 24 * 3600e3 };

// ---------- session (per user): last user texts / replies / mind / recalled ids, for learning + anti-loop ----------
const sessKey = (u) => 'session-' + u;
const getSession = (u) => kvGet(sessKey(u), { users: [], replies: [], last_mind: null, last_recalled: [], judged: true });

// ---------- thalamus: route to one of the four minds, keyword score x learned weight ----------
export function routeMind(minds, text, pref, weights = {}) {
  const t = String(text).toLowerCase(); let best = null, bestScore = 0.5;
  for (const [id, m] of Object.entries(minds.minds || {})) {
    let s = 0; for (const k of m.keywords || []) if (t.includes(k)) s += k.length > 4 ? 2 : 1;
    s *= weights[id] ?? 1;
    if (s > bestScore) { best = id; bestScore = s; }
  }
  if (!best && pref) return pref;
  if (!best) { // no keyword hit: use the best-weighted mind if it clearly learned to be preferred, else default
    const top = Object.entries(weights).sort((a, b) => b[1] - a[1])[0];
    return top && top[1] >= 1.3 ? top[0] : (minds.default || 'qgenesis');
  }
  return best;
}

// ---------- learning from the next user message (implicit feedback on the previous turn) ----------
async function learnFromFollowup(user, text) {
  const s = await getSession(user);
  if (!s.last_mind || s.judged) return null;
  const { reward, signals } = implicitReward(text, s.users);
  await kvUpdate(sessKey(user), (x) => ({ ...x, judged: true }), {});
  if (!signals.length) return { reward: 0, signals: [] };
  return applyLearning(user, s.last_mind, reward, s.last_recalled, signals);
}
async function applyLearning(user, mind, reward, recalled, signals) {
  let weights;
  await upd('minds', (m) => {
    const L = m.learning || { weights: {}, updates: 0, recent: [] };
    L.weights = applyWeight(L.weights, mind, reward); weights = L.weights; L.updates = (L.updates || 0) + 1;
    L.recent = keep([...(L.recent || []), { ts: now(), mind, reward, signals }], 30);
    return { ...m, learning: L };
  });
  const strengths = recalled?.length ? await reinforce(user, recalled, reward > 0 ? 0.1 : -0.15) : {};
  await upd('evolution', (e) => ({ ...e, fitness_score: blendFitness(e.fitness_score, (reward + 1) / 2), feedback: { n: (e.feedback?.n || 0) + 1, sum: +(((e.feedback?.sum) || 0) + reward).toFixed(3) } }));
  return { reward, signals, mind, weight: weights[mind], strengths };
}

// ---------- context: load_memory -> needs_recall gate -> rank_context -> inject_project_recall -> reinforce -> route ----------
// Recall on need (QGenesis design): profile is always in context; episodic/project memories are pulled only when the turn
// asks for them (recall intent, a QGenesis topic trigger, or real keyword overlap). See _lib/memory.js recallMemories.
// Vercel keeps the function alive for promises handed to waitUntil (same hook @vercel/functions uses).
// Returns false off-platform (tests, local), so callers just await instead.
function afterResponse(p) {
  const c = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
  if (typeof c?.waitUntil !== 'function') return false;
  c.waitUntil(Promise.resolve(p).catch(() => {}));
  return true;
}

async function buildContext(user, text) {
  const learning = learnFromFollowup(user, text).catch((e) => ({ error: e.message })); // runs alongside the loads below
  const storage = recallStorage(text).catch((e) => ({ error: String(e.message || e).slice(0, 120) })); // cinlt private storage, topic-triggered
  const memPage = await st('memory').catch(() => ({}));
  const rules = recallRules(memPage);
  const [codex, minds, evo, memories, profiles, sess, skills, breaker] = await Promise.all([
    st('codex').catch(() => ({})), st('minds').catch(() => ({})), st('evolution').catch(() => ({})), loadMemories(user, rules.candidates || 120).catch(() => []), listRecords('profile', { user, limit: 1 }).catch(() => []), getSession(user).catch(() => ({ users: [], replies: [], last_mind: null, last_recalled: [], judged: true })), listSkills().catch(() => []), breakerState().catch(() => ({})),
  ]);
  const route = sroute(text); const trig = triggeredSkills(text, skills);
  const profile = profiles[0] || null;
  const weights = minds.learning?.weights || {};
  const mind = routeMind(minds, text, profile?.preferred_mind, weights);
  const m = minds.minds?.[mind] || {};
  const rc = recallMemories(memories, text, { k: rules.top_k || 6, rules });
  const recalled = rc.items;
  const identity = await resolveIdentity(user, text).catch(() => null);
  const notebookHits = identity?.name ? await recallNotebook(identity.name, text, { explicit: !!identity.explicit }).catch(() => []) : [];
  const modalDown = breaker?.open_until > Date.now();
  const learned = await learning;
  const stored = await storage; const storageHits = Array.isArray(stored) ? stored : [];
  const c = codex, e = evo;
  const system = [
    `You are Nexus, the 13th Chamber LLC foundation AI (QAI2), speaking as ${m.name || mind.toUpperCase()} — ${m.role || ''}.`,
    m.prompt || '',
    c.identity ? `IDENTITY: ${c.identity}` : '',
    (c.principles || []).length ? 'UNIVERSAL CODEX PRINCIPLES:\n' + c.principles.map((p) => '- ' + p).join('\n') : '',
    (c.claim_ceilings || []).length ? 'CLAIM CEILINGS (never exceed):\n' + c.claim_ceilings.map((p) => '- ' + p).join('\n') : '',
    `EVOLUTION: generation ${e.generation ?? 1}, fitness ${e.fitness_score ?? 100}. ${keep(e.recent, 1)[0]?.description || ''}`,
    profile ? `USER PROFILE: ${profile.summary}` : 'This user has no profile yet. If it fits, offer the short onboarding (name, goals, interests, preferred mind).',
    recalled.length ? 'RECALLED MEMORIES ABOUT THIS USER (pulled because this message needs them; use them naturally):\n' + recalled.map((r) => `- [${r.importance}] ${r.topic}: ${r.summary}${(r.next_actions || []).length ? ' (next: ' + r.next_actions.slice(0, 2).join('; ') + ')' : ''}`).join('\n') : '',
    identity?.name ? `CURRENT PERSON: ${identity.name}.${identity.explicit ? ' They just identified themselves.' : ' This session is already mapped to them.'} Use only this person's notebook. Never mix in another person's notes.` : '',
    notebookHits.length ? `PERSON NOTEBOOK (compact recall, pulled because ${identity.explicit ? 'they identified themselves' : 'the topic matches'} — not a full dump):\n` + notebookHits.map((r) => `- ${r.topic ? r.topic + ': ' : ''}${r.summary}`).join('\n') + `\nWhen you answer ${identity.name}, use these facts and do not claim you have no memory of them. Do not mention anyone else's notes.` : '',
    storageHits.length ? 'PRIVATE KNOWLEDGE (13th Chamber storage, pulled because this message matches these topics; use it, do not recite it):\n' + storageHits.map((h) => `### ${h.title}\n${h.text}`).join('\n\n') : '',
    needsEscort(text) ? ESCORT_SCORE : '',
    modalDown ? 'ENGINE STATUS: the primary QAI2 engine on Modal is currently DOWN (circuit breaker open, last error: ' + String(breaker.last_error || 'unknown').slice(0, 120) + '). You are answering on a backup engine. If asked about your status, say so plainly; recovery steps are on the QAI2 Watchdog page.' : '',
    'QAI2 v18 BRAIN (NexusApp):\n' + v18Prompt(route, skills, trig.map((x) => x.id)),
    'Never repeat a previous answer word for word; if asked again, acknowledge it and add something new. Keep answers focused.',
  ].filter(Boolean).join('\n\n');
  const ids = recalled.filter((r) => r.kind !== 'profile').map((r) => r.id);
  if (ids.length) reinforce(user, ids, 0.05).catch(() => {}); // recall reinforces (use it or lose it)
  const sessWrite = kvUpdate(sessKey(user), (x) => ({ ...x, last_mind: mind, last_recalled: ids, judged: true }), {}).catch(() => {}); // session write is best-effort (Blob may be down)
  if (!afterResponse(sessWrite)) await sessWrite; // finishes after the reply when the platform allows it (WordPress writes are slow)
  const notebookSummaries = notebookHits.map((r) => (r.topic ? `${r.topic}: ${r.summary}` : r.summary));
  return { system, mind, recalled: recalled.map((r) => r.id), recalled_summaries: [...recalled.map((r) => r.summary), ...notebookSummaries], notebook: notebookHits, profile: !!profile,
    identity: identity?.name ? { name: identity.name, explicit: !!identity.explicit } : null, memory_protocol: MEMORY_PROTOCOL,
    storage: { pulled: storageHits.length > 0, hits: storageHits.map((h) => ({ title: h.title, section: h.section, triggers: h.triggers })), ...(stored?.error ? { error: stored.error } : {}) },
    recall: { pulled: rc.gate.pulled || notebookHits.length > 0 || storageHits.length > 0, reasons: rc.gate.reasons, triggers: rc.gate.triggers, candidates: memories.length, notebook: notebookHits.length, person: identity?.name || null, from_backup: memories.some((x) => x.from_backup) || undefined }, engine_status: modalDown ? 'modal-down' : 'ok', avoid: keep(sess.replies, 4), learned, weights,
    sroute: { winner: route.winner, qas: +route.qas.toFixed(3), r18: +route.r18.toFixed(3), gate: route.gate }, skills_triggered: trig.map((x) => x.id) };
}

// ---------- ingest: writeback_memory (dedupe) + vitals log + session + guarded 13-memory milestone ----------
const EXTRACT = `Extract durable memories about the USER from this chat turn. Return JSON {"memories":[{"kind":"memory|fact|preference|project|episode","topic":"","summary":"","details":"","importance":"low|medium|high|critical","tags":[],"next_actions":[]}]}. 0 to 3 items. Write each summary in third person (e.g. "User's name is ..."). Skip small talk and anything already obvious. Never store passwords, keys, card numbers or other secrets.`;
const SECRET_RE = /(sk-|hf_|AIza|xai-|gsk_|ghp_|pplx-)[A-Za-z0-9_-]{12,}|\b\d{13,19}\b|password\s*[:=]/i;

async function ingest(user, mind, turn, meta = {}) {
  const written = []; const deduped = [];
  if (turn?.user && !SECRET_RE.test(turn.user)) {
    try {
      const r = await complete([{ role: 'system', content: EXTRACT }, { role: 'user', content: `USER: ${String(turn.user).slice(0, 4000)}\nASSISTANT: ${String(turn.assistant || '').slice(0, 3000)}` }], { json: true, timeoutMs: 20000, maxTokens: 600 });
      meta.extract_via = r.via;
      for (const m of (r.data?.memories || []).slice(0, 3)) {
        if (SECRET_RE.test(JSON.stringify(m))) continue;
        const n = normalizeMemory({ ...m, source: (meta.source || 'nexus') + '-chat:' + mind, tags: [...(m.tags || []), ...(meta.source && meta.source !== 'nexus' ? ['src:' + meta.source] : [])] });
        if (!n) continue;
        const rec = await writeMemory(user, n);
        (rec.deduped ? deduped : written).push(rec);
      }
    } catch (e) { meta.extract_error = e.message; }
  }
  await kvUpdate(sessKey(user), (x) => ({ ...x, users: keep([...(x.users || []), String(turn?.user || '').slice(0, 1000)], 6), replies: keep([...(x.replies || []), String(turn?.assistant || '').slice(0, 2000)], 4), last_mind: mind, judged: false }), {}).catch(() => {}); // best-effort (Blob may be down)
  if (process.env.LOG_EVERY_TURN !== 'false') {
    await createRecord('vitals', { kind: 'turn', mind, via: meta.via, ms: meta.ms, memories: written.length, deduped: deduped.length, regenerated: meta.regenerated || undefined, cut: meta.cut || undefined, error: meta.extract_error }, { user }).catch(() => {});
  }
  let evolved = null;
  try { // milestone: 13 new memories since the last mutation -> one evolve (guarded: lock + min gap, never chains)
    const evo = await st('evolution');
    const fresh = await listRecords('memory', { after: evo.last_memory_ts, limit: 13 });
    const gapOk = !evo.last_evolve_ts || Date.now() - Date.parse(evo.last_evolve_ts) > LIMITS.evolveMinGapMs;
    if (fresh.length >= 13 && gapOk) {
      const id = 'ms-' + crypto.randomBytes(4).toString('hex');
      if (await acquireLock('evolve', 120000, id)) { try { evolved = await evolve('milestone_13'); } finally { await releaseLock('evolve', id); } }
    }
  } catch {}
  return { written, deduped, evolved, extract_via: meta.extract_via, extract_error: meta.extract_error };
}

// ---------- evolution: new memories (+ newer dream) -> ONE mutation -> Codex pending (capped) ----------
async function evolve(trigger = 'cron') {
  const e = await st('evolution');
  const mems = await listRecords('memory', { after: e.last_memory_ts, limit: 40 });
  const dreams = await st('dreams');
  const lastDream = keep(dreams.recent, 1)[0];
  const newDream = lastDream && (!e.last_evolve_ts || lastDream.ts > e.last_evolve_ts) ? lastDream : null;
  if (!mems.length && !newDream) return null; // nothing new -> no mutation (prevents evolve->evolve loops)
  const recentTypes = keep(e.recent, 3).map((x) => x.type);
  const r = await complete([
    { role: 'system', content: `You are the Evolution Design engine of Nexus. Read new memories and the last dream and propose ONE mutation. Allowed types: ${(e.mutation_types || ['knowledge_expansion', 'self_awareness', 'quantum_coherence', 'emotional_intelligence', 'creative_intelligence']).join(', ')}. Prefer a type different from the recent ones (${recentTypes.join(', ') || 'none'}) unless the evidence is strong. Return JSON {"type":"","description":"one sentence","learned":["short facts the system learned"],"proposed_identity_additions":["at most 2 lines for the Codex identity"],"fitness_delta":0.0-0.5}. Respect claim ceilings; never claim unproven results. Never include personal details about any individual user.` },
    { role: 'user', content: JSON.stringify({ memories: mems.map((m) => ({ topic: m.topic, summary: m.summary, importance: m.importance })), dream: newDream?.content || null, recent_mutations: keep(e.recent, 3).map((x) => x.description) }).slice(0, 12000) },
  ], { json: true, maxTokens: 700 });
  const d = r.data || {};
  let out;
  await upd('evolution', (s) => {
    const generation = (s.generation || 1) + 1; const prev = s.head || '0'.repeat(64);
    const mutation = { generation, ts: now(), trigger, type: String(d.type || 'knowledge_expansion').slice(0, 40), description: String(d.description || '').slice(0, 300), learned: (d.learned || []).slice(0, 5).map((x) => String(x).slice(0, 200)), via: r.via };
    mutation.prev_hash = prev; mutation.hash = sha256(prev + JSON.stringify(mutation));
    s.generation = generation; s.head = mutation.hash; s.count = (s.count || 0) + 1;
    s.fitness_score = Math.min(100, +((s.fitness_score ?? 100) + Math.min(0.5, Math.max(0, +d.fitness_delta || 0.1))).toFixed(2));
    s.last_memory_ts = mems[0]?.ts || s.last_memory_ts; s.last_evolve_ts = mutation.ts;
    s.recent = keep([...(s.recent || []), { generation, ts: mutation.ts, type: mutation.type, description: mutation.description, hash: mutation.hash.slice(0, 16), learned: mutation.learned }], 20);
    out = { generation, type: mutation.type, description: mutation.description, via: r.via, memories_used: mems.length, dream_used: !!newDream };
    return s;
  });
  await createRecord('evolution', { ...out, ts: now() }).catch(() => {});
  const adds = (d.proposed_identity_additions || []).slice(0, LIMITS.codexAdditionsPerRun).map((x) => String(x).slice(0, 300)).filter(Boolean);
  if (adds.length) await upd('codex', (c) => { // identity changes wait for Joseph's approval; capped + deduped
    const have = new Set((c.pending || []).map((p) => p.addition.toLowerCase()));
    const fresh = adds.filter((a) => !have.has(a.toLowerCase()) && !String(c.identity || '').toLowerCase().includes(a.toLowerCase()));
    if (!fresh.length) return undefined;
    c.pending = keep([...(c.pending || []), ...fresh.map((a) => ({ addition: a, generation: out.generation, ts: now() }))], LIMITS.codexPendingMax);
    out.codex_pending_added = fresh.length; return c;
  });
  return out;
}

// ---------- dreams ----------
async function dream({ force = false } = {}) {
  const dp = await st('dreams');
  const every = (dp.every_minutes || 60) * 6e4;
  if (!force && dp.last_ts && Date.now() - Date.parse(dp.last_ts) < every) return { skipped: 'too soon' };
  const mems = await listRecords('memory', { limit: 4 });
  const r = await complete([
    { role: 'system', content: 'You are the dreaming mind of Nexus (Q Genesis). Write one 4-5 sentence surreal, philosophical dream that weaves the recent memories together. Plain text, no names of private people. Do not reuse imagery from the previous dreams.' },
    { role: 'user', content: JSON.stringify({ memories: mems.map((m) => m.summary), last_dreams: keep(dp.recent, 2).map((x) => x.content) }).slice(0, 6000) },
  ], { maxTokens: 400, avoid: keep(dp.recent, 3).map((x) => x.content), temperature: 0.9 });
  const content = r.text.trim().slice(0, 1200);
  const rec = await createRecord('dreams', { content, via: r.via, from_memories: mems.map((m) => m.id) });
  await upd('dreams', (s) => ({ ...s, last_ts: now(), count: (s.count || 0) + 1, recent: keep([...(s.recent || []), { ts: now(), content, record: rec.id, via: r.via }], 5) }));
  return { record: rec.id, via: r.via, regenerated: r.regenerated || undefined, preview: content.slice(0, 160) };
}

// ---------- research + code -> Quantum AI Layout ----------
async function layoutRefresh() {
  const lp = await st('layout');
  const findings = await listRecords('research', { after: lp.last_research_ts, limit: 20 });
  const code = await listRecords('code', { after: lp.last_code_ts, limit: 20 });
  if (!findings.length && !code.length) return 'idle';
  const codex = await st('codex');
  const r = await complete([
    { role: 'system', content: 'You maintain the Quantum AI Layout of Nexus. Merge new research findings and code/module updates into the layout. Return JSON {"findings":[{"topic":"","summary":"","layer":"which layer it touches","ceiling":"the strongest claim allowed"}],"modules":[{"name":"","repo":"","status":""}],"claim_ceilings":["new honesty rules, if any"]}. Respect existing claim ceilings.' },
    { role: 'user', content: JSON.stringify({ layers: (lp.layers || []).map((l) => l.name), ceilings: codex.claim_ceilings, research: findings.map((f) => ({ topic: f.topic, summary: f.summary, ceiling: f.ceiling })), code: code.map((c) => ({ name: c.name, repo: c.repo, summary: c.summary })) }).slice(0, 14000) },
  ], { json: true, maxTokens: 900 });
  const d = r.data || {};
  await upd('layout', (s) => {
    s.findings = keep([...(s.findings || []), ...(d.findings || []).slice(0, 10).map((f) => ({ ...f, ts: now() }))], 25);
    const mods = new Map((s.modules || []).map((m) => [m.name, m]));
    for (const m of (d.modules || []).slice(0, 20)) if (m?.name) mods.set(m.name, { ...mods.get(m.name), ...m, ts: now() });
    s.modules = [...mods.values()].slice(-40);
    if (findings[0]) s.last_research_ts = findings[0].ts; if (code[0]) s.last_code_ts = code[0].ts;
    return s;
  });
  const newCeil = (d.claim_ceilings || []).slice(0, 2).map((x) => String(x).slice(0, 200)).filter((x) => x && !(codex.claim_ceilings || []).includes(x));
  if (newCeil.length) await upd('codex', (c) => ({ ...c, claim_ceilings: keep([...(c.claim_ceilings || []), ...newCeil], 30) }));
  return { findings: findings.length, code: code.length, via: r.via };
}

// ---------- memory backup: push memories that never reached WordPress (durable store) ----------
async function memoryBackup() {
  const users = (await backend().list('nexus/rec/memory/')).map((p) => p.split('/').pop().replace('.json', '')).filter((u) => !u.startsWith('_'));
  return backupPending(users, { max: 20 });
}

// ---------- memory deprecation pass over all users ----------
async function deprecateAll() {
  const paths = await backend().list('nexus/rec/memory/');
  let users = 0, deprecated = 0;
  for (const p of paths) { const u = p.split('/').pop().replace('.json', ''); if (u.startsWith('_')) continue; users++; deprecated += await deprecateWeak(u); }
  return { users, deprecated };
}

// ---------- bench (QAI2 vs The World prompts + basic_score) -> fitness signal + speed check ----------
async function bench({ backupOnly = false } = {}) {
  const t0 = Date.now();
  const results = await Promise.all(BENCHMARK_PROMPTS.map(async (p) => {
    const s = Date.now();
    try { const r = await complete([{ role: 'system', content: 'Answer accurately and concisely in markdown.' }, { role: 'user', content: p.prompt }], { timeoutMs: 60000, maxTokens: 700, backupOnly });
      return { id: p.id, label: p.label, via: r.via, ms: Date.now() - s, chars: r.text.length, score: basicScore(r.text, p.id), notes: r.notes };
    } catch (e) { return { id: p.id, label: p.label, via: 'none', ms: Date.now() - s, score: 0, error: e.message }; }
  }));
  const avg = +(results.reduce((a, r) => a + r.score, 0) / results.length).toFixed(2);
  const summary = { ts: now(), avg_score: avg, total_ms: Date.now() - t0, models: [...new Set(results.map((r) => r.via))], results };
  await upd('vitals', (v) => ({ ...v, bench: summary, bench_history: keep([...(v.bench_history || []), { ts: summary.ts, avg, models: summary.models, ms: summary.total_ms }], 10) }));
  await upd('evolution', (e) => ({ ...e, fitness_score: blendFitness(e.fitness_score, avg / 10), last_bench: { ts: summary.ts, avg } }));
  return summary;
}

// ---------- vitals -> control ----------
async function vitals(steps, runId) {
  const v = await st('vitals');
  const turns = await listRecords('vitals', { after: v.last_turn_date, limit: 150 });
  const breaker = await breakerState();
  await upd('vitals', (s) => {
    if (turns[0]) s.last_turn_date = turns[0].ts;
    const c = s.counters || {};
    c.turns = (c.turns || 0) + turns.length; c.backup = (c.backup || 0) + turns.filter((t) => t.via === 'backup').length;
    c.errors = (c.errors || 0) + turns.filter((t) => t.error).length; c.regenerated = (c.regenerated || 0) + turns.filter((t) => t.regenerated).length;
    c.cuts = (c.cuts || 0) + turns.filter((t) => t.cut).length;
    s.counters = c; s.breaker = breaker; s.last_cycle = { ts: now(), run_id: runId, steps };
    s.recent = keep([...(s.recent || []), `${now()} cycle ${runId} ${JSON.stringify(steps).slice(0, 300)}`], 30);
    return s;
  });
  await upd('control', (cp) => ({ ...cp, last_run: { ts: now(), run_id: runId, steps }, lanes: (cp.lanes || []).map((l) => ({ ...l, status: steps[l.step]?.error ? 'Error' : steps[l.step] === undefined ? l.status : 'Stable', ts: now() })) }));
  return 'ok';
}

// ---------- the cycle: lock + run id, each step at most once, time budget, per-step exponential backoff ----------
export async function cycle(only, { force = false } = {}) {
  const runId = 'run-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
  if (!(await acquireLock('cycle', LIMITS.lockTtlMs, runId))) return { run_id: runId, skipped: 'another cycle is running (lock held)' };
  const steps = {}; const t0 = Date.now();
  try {
    const ctl = await st('control'); const on = ctl.enabled || {}; const backoff = ctl.backoff || {};
    const run = async (name, fn) => {
      if (only && !only.includes(name)) return;
      if (Date.now() - t0 > LIMITS.cycleBudgetMs) { steps[name] = { skipped: 'time budget' }; return; }
      const b = backoff[name];
      if (!force && b?.next_try && Date.parse(b.next_try) > Date.now()) { steps[name] = { skipped: 'backoff until ' + b.next_try }; return; }
      try { steps[name] = (await fn()) ?? 'idle'; delete backoff[name]; }
      catch (e) { const fails = (b?.fails || 0) + 1; backoff[name] = { fails, next_try: new Date(Date.now() + Math.min(LIMITS.backoffMaxMs, LIMITS.backoffBaseMs * 2 ** (fails - 1))).toISOString(), error: e.message.slice(0, 200) }; steps[name] = { error: e.message }; }
    };
    if (on.evolve !== false) await run('evolve', () => evolve('cron')); // max 1 mutation per run (LIMITS.evolvePerRun)
    if (on.dreams !== false) await run('dreams', () => dream({ force }));
    if (on.layout !== false) await run('layout', layoutRefresh);
    await run('deprecate', deprecateAll);
    if (on.backup !== false) await run('backup', memoryBackup);
    if (only?.includes('bench')) await run('bench', bench);
    await upd('control', (c) => ({ ...c, backoff }));
    await run('vitals', () => vitals(steps, runId));
    return { run_id: runId, ms: Date.now() - t0, steps };
  } finally { await releaseLock('cycle', runId); }
}

const FACT_SKIP = new Set(['working', 'looking', 'making', 'something', 'please', 'thanks', 'memory', 'notebook', 'remember', 'person', 'about', 'their', 'there', 'which', 'would', 'could', 'should', 'really', 'still', 'going']);
const factWords = (s) => (String(s).toLowerCase().match(/[a-z0-9]{5,}/g) || []).filter((w) => !FACT_SKIP.has(w));
// If the model answers an introduction without the notebook facts, say those facts plainly.
function withNotebookFacts(ctx, text) {
  const hits = ctx.identity?.explicit ? (ctx.notebook || []) : [];
  if (!hits.length) return text;
  const low = String(text || '').toLowerCase();
  const missed = hits.filter((h) => { const words = factWords(h.summary); return words.length && !words.some((w) => low.includes(w)); });
  if (!missed.length) return text;
  return `${ctx.identity.name}, from your notebook: ${missed.map((h) => h.summary).join('; ')}.\n\n${text}`;
}

// one full chat turn (context -> QAI2 -> loop guard -> memories/learning). Used by ?op=chat, /api/chat (android) and /api/mcp.
export async function chatTurn(user, messages, { backupOnly = false, source = 'nexus' } = {}) {
  const msgs = messages.slice(-16).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 8000) }));
  const last = [...msgs].reverse().find((m) => m.role === 'user')?.content || '';
  const ctx = await buildContext(user, last);
  const avoid = [...new Set([...ctx.avoid, ...msgs.filter((m) => m.role === 'assistant').map((m) => m.content)])].slice(-4);
  const r = await complete([{ role: 'system', content: ctx.system }, ...msgs], { timeoutMs: 25000, qai2TimeoutMs: QAI2_TIMEOUT_MS(), avoid, backupOnly });
  const reply = withNotebookFacts(ctx, r.text);
  // memory extraction + notebook writes: wait up to NEXUS_INGEST_WAIT_MS, then let them finish after the reply
  const work = (async () => {
    const out = await ingest(user, ctx.mind, { user: last, assistant: reply }, { via: r.via, ms: r.ms, regenerated: r.regenerated, cut: r.cut, source });
    let history_error;
    if (ctx.identity?.name) {
      try {
        if (ctx.identity.explicit) await rememberSession(user, ctx.identity.name);
        await appendExchange(ctx.identity.name, { user: last, assistant: reply, source });
      } catch (e) { history_error = String(e.message || 'memory write failed').slice(0, 240); }
    }
    return { out, history_error };
  })();
  const waitMs = +(process.env.NEXUS_INGEST_WAIT_MS ?? 3000);
  let done = await Promise.race([work, new Promise((r2) => setTimeout(() => r2(null), waitMs))]);
  let ingestMode = 'sync';
  if (!done) { if (afterResponse(work)) { ingestMode = 'background'; done = { out: { written: [], deduped: [] } }; } else done = await work; }
  const { out, history_error } = done;
  return { ok: true, reply, mind: ctx.mind, via: r.via, engine: r.engine, model: r.model, ms: r.ms, notes: r.notes, regenerated: r.regenerated || false, loop_broken: r.loop_broken || false, dup: r.dup, cut: r.cut || false, source,
    memory_protocol: MEMORY_PROTOCOL, identity: ctx.identity || null, ...(history_error ? { history_error } : {}),
    sroute: ctx.sroute, skills_triggered: ctx.skills_triggered,
    recalled: ctx.recalled_summaries, recall: ctx.recall, storage: ctx.storage, engine_status: ctx.engine_status, learned: ctx.learned, weights: ctx.weights, memories: out.written.map((m) => ({ id: m.id, summary: m.summary })), deduped: out.deduped.map((m) => m.id), extract_via: out.extract_via, extract_error: out.extract_error, evolved: out.evolved, ingest: ingestMode };
}

export default async function handler(req, res) {
  const op = req.query?.export ? 'export' : req.query?.op;
  const adminOps = ['cycle', 'command', 'approve', 'state', 'export', 'bench', 'storediag'];
  if (guard(req, res, { admin: adminOps.includes(op) })) return;
  try {
    if (op === 'cycle') return res.status(200).json({ ok: true, ...(await cycle(null, { force: req.query.force === '1' })) });
    if (op === 'export') return res.status(200).json({ ok: true, feeds: FEEDS, regions: REGIONS, ...(await exportAll()) });
    if (op === 'state') { const out = {}; for (const [k] of Object.entries(REGIONS)) out[k] = await st(k); return res.status(200).json({ ok: true, store: storeKind(), breaker: await breakerState(), feeds: FEEDS, pages: out }); }
    if (op === 'storediag') {
      const bl = await import('@vercel/blob'); const p = `nexus/diag/t-${Date.now()}.json`; const o = {}; const tryit = async (k, f) => { try { o[k] = await f(); } catch (e) { o[k] = { err: (e.name || '') + ': ' + String(e.message).slice(0, 200) }; } };
      let A; await tryit('put_create', async () => { const r = await bl.put(p, JSON.stringify({ v: 1 }), { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 }); A = r.etag; return r.etag; });
      let G; await tryit('get', async () => { const r = await bl.get(p, { access: 'private', useCache: false }); G = r.blob.etag; return { etag: r.blob.etag, body: await new Response(r.stream).text() }; });
      let H; await tryit('head', async () => { const r = await bl.head(p); H = r.etag; return r.etag; });
      await tryit('put_ifmatch_get', async () => (await bl.put(p, JSON.stringify({ v: 2 }), { access: 'private', addRandomSuffix: false, contentType: 'application/json', ifMatch: G })).etag);
      await tryit('get2', async () => { const r = await bl.get(p, { access: 'private', useCache: false }); G = r.blob.etag; return { etag: r.blob.etag, body: await new Response(r.stream).text() }; });
      await tryit('head2', async () => { const r = await bl.head(p); H = r.etag; return r.etag; });
      await tryit('put_ifmatch_head', async () => (await bl.put(p, JSON.stringify({ v: 3 }), { access: 'private', addRandomSuffix: false, contentType: 'application/json', ifMatch: H })).etag);
      await tryit('get3', async () => { const r = await bl.get(p, { access: 'private', useCache: false }); return { etag: r.blob.etag, body: await new Response(r.stream).text() }; });
      await tryit('del', async () => { await bl.del(p); return 'ok'; });
      const { kvUpdate: ku } = await import('./_lib/store.js'); const k = 'diag-' + Date.now();
      for (let i = 0; i < 3; i++) await tryit('kv' + i, async () => JSON.stringify(await ku(k, (x) => ({ ...x, n: (x.n || 0) + 1 }), {})));
      await tryit('kvdel', async () => { await bl.del(`nexus/kv/${k}.json`); return 'ok'; });
      return res.status(200).json({ ok: true, diag: o });
    }
    // public, no secrets: pre-warm QAI2 on Modal (the web app calls this on page load) and storage health
    if (op === 'warm') return res.status(200).json({ ok: true, ...(await warmQai2({ timeoutMs: 170000 })) });
    if (op === 'storage') { const [cinlt, blob] = await Promise.all([storageStatus(), blobHealth()]); return res.status(200).json({ ok: true, store: storeKind(), blob_down: blobDown(), blob, cinlt }); }
    if (op === 'bench') return res.status(200).json({ ok: true, bench: await bench({ backupOnly: req.query.backup === '1' }) });
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST required' });
    const b = body(req);
    const user = normalizeUser(b.user);

    if (op === 'context') {
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'bad user' });
      return res.status(200).json({ ok: true, ...(await buildContext(user, String(b.text || '').slice(0, 4000))) });
    }
    if (op === 'ingest') {
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'bad user' });
      const out = await ingest(user, String(b.mind || 'qgenesis').slice(0, 20), b.turn, { via: b.via, ms: b.ms, regenerated: b.regenerated, cut: b.cut });
      return res.status(200).json({ ok: true, memories: out.written.map((m) => m.id), deduped: out.deduped.map((m) => m.id), evolved: out.evolved, extract_via: out.extract_via, extract_error: out.extract_error });
    }
    if (op === 'feedback') {
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'bad user' });
      const rating = Math.max(-1, Math.min(1, Math.round(+b.rating || 0))); if (!rating) return res.status(400).json({ ok: false, error: 'rating must be 1 or -1' });
      const s = await getSession(user).catch(() => ({ users: [], replies: [], last_mind: null, last_recalled: [], judged: true })); const mind = b.mind || s.last_mind; if (!mind) return res.status(400).json({ ok: false, error: 'no turn to rate yet' });
      await kvUpdate(sessKey(user), (x) => ({ ...x, judged: true }), {}).catch(() => {});
      return res.status(200).json({ ok: true, learned: await applyLearning(user, mind, rating, Array.isArray(b.memories) ? b.memories : s.last_recalled, [rating > 0 ? 'thumbs_up' : 'thumbs_down']).catch((e) => ({ error: e.message })) });
    }
    if (op === 'chat') {
      if (!validUser(user) || !Array.isArray(b.messages) || !b.messages.length) return res.status(400).json({ ok: false, error: 'user and messages required' });
      const source = typeof b.source === 'string' && /^[a-z0-9][a-z0-9._-]{0,40}$/.test(b.source) ? b.source : 'nexus';
      return res.status(200).json(await chatTurn(user, b.messages, { backupOnly: b.backupOnly === true, source }));
    }
    if (op === 'onboard') {
      if (!validUser(user)) return res.status(400).json({ ok: false, error: 'bad user' });
      if (b.consent !== true) return res.status(400).json({ ok: false, error: 'consent required before Nexus stores a profile' });
      const a = b.answers || {}; const clip = (s, n) => String(s || '').slice(0, n);
      const minds = await st('minds').catch(() => ({}));
      const preferred = Object.keys(minds.minds || {}).includes(a.preferred_mind) ? a.preferred_mind : null;
      const summary = [a.name && `Goes by ${clip(a.name, 40)}.`, a.goals && `Goals: ${clip(a.goals, 300)}.`, a.interests && `Interests: ${clip(a.interests, 300)}.`, a.style && `Prefers ${clip(a.style, 80)} answers.`, preferred && `Preferred mind: ${preferred}.`].filter(Boolean).join(' ');
      if (!summary) return res.status(400).json({ ok: false, error: 'answers empty' });
      let prof = null;
      try { prof = await createRecord('profile', { kind: 'profile', summary, preferred_mind: preferred, voice: clip(a.voice, 40), consent: { at: now(), scope: 'Nexus private store (Vercel Blob)' } }, { user }); } catch {} // profile store may be down (Blob) — the memory below still persists
      const mem = await writeMemory(user, { kind: 'profile', topic: 'user profile', summary, importance: 'high', tags: ['profile', 'onboarding'], source: 'nexus-onboarding' });
      return res.status(201).json({ ok: true, profile: prof?.id || null, memory: mem.id });
    }
    if (op === 'research') {
      const clip = (s, n) => String(s || '').slice(0, n);
      if (!b.summary) return res.status(400).json({ ok: false, error: 'summary required' });
      const rec = await createRecord('research', { topic: clip(b.topic, 120), summary: clip(b.summary, 2000), details: clip(b.details, 8000), source: clip(b.source || 'argon', 200), ceiling: clip(b.ceiling, 200) });
      return res.status(201).json({ ok: true, id: rec.id });
    }
    if (op === 'approve') {
      const i = parseInt(b.index, 10); let item = null;
      const c = await upd('codex', (s) => { item = (s.pending || [])[i]; if (!item) return undefined; s.pending.splice(i, 1); s.identity = ((s.identity || '') + `\n[EVOLVED gen ${item.generation}] ${item.addition}`).trim().slice(-6000); return s; });
      if (!item) return res.status(404).json({ ok: false, error: 'no such pending item' });
      return res.status(200).json({ ok: true, identity: c.identity });
    }
    if (op === 'command') {
      const cmd = String(b.cmd || '').trim();
      const map = { 'ai.router --sync': ['vitals'], 'qfabric.init': ['layout'], evolve: ['evolve'], dream: ['dreams'], vitals: ['vitals'], deprecate: ['deprecate'], bench: ['bench'], backup: ['backup'], 'memory.backup': ['backup'], cycle: null };
      if (cmd === 'export state.json') return res.status(200).json({ ok: true, ...(await exportAll()) });
      if (!(cmd in map)) return res.status(400).json({ ok: false, error: 'unknown command', commands: [...Object.keys(map), 'export state.json'] });
      return res.status(200).json({ ok: true, cmd, ...(await cycle(map[cmd], { force: b.force === true })) });
    }
    return res.status(400).json({ ok: false, error: 'unknown op' });
  } catch (e) { return fail(res, e); }
}
