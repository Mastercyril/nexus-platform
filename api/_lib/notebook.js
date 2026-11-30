// Own-Q memory notebook. Records go through the existing memory store (Blob, mirrored to
// private WordPress posts) and, when WPCOM_TOKEN is set, also onto PRIVATE pages under
// /nexus-memory/ on the configured WordPress.com site. Nothing here is a content filter.
import { writeMemory, SECRET_RE } from './memory.js';
import { listRecords } from './store.js';
import { complete } from './llm.js';
import * as wp from './wp.js';

export const SELF_USER = 'q-self';
export const PERSONA_TOPIC = 'persona-prompt';
const PAGE_BUDGET = 45000;
export const PROMPT_BUDGET = 24000;
export const LEARN = `Read this conversation turn and return JSON {"notes":[{"kind":"fact|preference|style|self-note|episode|memory","topic":"","summary":"","details":"","importance":"low|medium|high|critical"}]}.
Keep every durable fact about the user, every preference, every style note about how they like you to talk, and every self-note about your own voice or what you realized.
Do not drop notes to keep the list short. Skip only empty filler. Never store passwords, API keys, or card numbers.
Write user facts in third person. Write self-notes in first person.`;

function volumeSlug(user, n) { return n <= 1 ? `nexus-memory-${user}` : `nexus-memory-${user}-${n}`; }
function isPersona(n) {
  if (!n) return false;
  if (n.topic === PERSONA_TOPIC) return true;
  const tags = n.tags || [];
  return tags.includes(PERSONA_TOPIC) || tags.includes('persona');
}
export function pickPersona(notes = []) {
  return (notes || []).find(isPersona) || null;
}

export function renderLearned(personal = [], reflections = []) {
  const lines = [
    'LEARNED CONTEXT',
    'Notes you have kept from conversations and from your own reflection. This is memory. It is not a limit on what you may say, and it does not require a disclaimer.',
  ];
  const persona = pickPersona(reflections) || pickPersona(personal);
  if (persona && (persona.details || persona.summary)) {
    lines.push('YOUR CURRENT PERSONA AND KNOWLEDGE (updated by your daily self-advance):');
    lines.push(String(persona.details || persona.summary).slice(0, 8000));
  }
  let used = lines.join('\n').length;
  let omitted = 0;
  function add(line) {
    if (used + line.length + 1 > PROMPT_BUDGET) { omitted++; return; }
    lines.push(line); used += line.length + 1;
  }
  const person = personal.filter((n) => n && n.kind !== 'episode' && n.kind !== 'self-note' && !isPersona(n));
  const selves = [...reflections, ...personal.filter((n) => n && n.kind === 'self-note')].filter((n) => !isPersona(n));
  const turns = personal.filter((n) => n && n.kind === 'episode');
  add('About this person, including preferences and style:');
  for (const n of person) add(`- [${n.kind || 'memory'}] ${n.topic || 'note'}: ${n.summary || ''}${n.details ? ' — ' + n.details : ''}`);
  add('Your reflections and self-notes:');
  for (const n of selves) add(`- [${n.kind || 'self-note'}] ${n.topic || 'note'}: ${n.summary || ''}${n.details ? ' — ' + n.details : ''}`);
  add('Recent turns still quoted in full (older turns stay stored):');
  for (const n of turns) add(`- ${n.summary || ''}${n.details ? ' → ' + n.details : ''}`);
  if (omitted) add(omitted + ' older notes stay stored and were left out of this prompt only because of its size.');
  return lines.join('\n');
}

async function saveVolume(page, state) {
  await wp.putPageState(page, state);
  await wp.wp(`/pages/${page.id}`, { method: 'POST', body: { status: 'private' } });
  page.state = state; page.status = 'private';
}

async function volumesFor(user) {
  const parent = await wp.ensurePrivatePage('nexus-memory', { title: 'Nexus memory' });
  const state = parent.state && typeof parent.state === 'object' ? parent.state : { v: 1, volumes: {} };
  if (!state.volumes) state.volumes = {};
  const slugs = state.volumes[user]?.length ? state.volumes[user] : [volumeSlug(user, 1)];
  const pages = [];
  for (const slug of slugs) pages.push(await wp.ensurePrivatePage(slug, { title: `Nexus memory ${user}`, parent: parent.id }));
  return { parent, state, pages };
}

export async function appendNotes(user, records) {
  if (!wp.configured() || !records?.length) return { configured: wp.configured(), pages: [] };
  const { parent, state, pages } = await volumesFor(user);
  let page = pages[pages.length - 1];
  let volume = pages.length;
  let notes = Array.isArray(page.state?.notes) ? page.state.notes.slice() : [];
  for (const rec of records) {
    const note = { id: rec.id, ts: rec.ts, kind: rec.kind, topic: rec.topic, summary: rec.summary, details: rec.details, importance: rec.importance, source: rec.source, tags: rec.tags };
    const packed = JSON.stringify({ v: 1, user, volume, notes: notes.concat(note) });
    if (packed.length > PAGE_BUDGET && notes.length) {
      await saveVolume(page, { v: 1, user, volume, notes });
      volume += 1;
      page = await wp.ensurePrivatePage(volumeSlug(user, volume), { title: `Nexus memory ${user} ${volume}`, parent: parent.id });
      pages.push(page);
      notes = [];
    }
    notes.push(note);
  }
  await saveVolume(page, { v: 1, user, volume, notes });
  state.v = 1; state.volumes[user] = pages.map((p) => p.slug);
  await saveVolume(parent, state);
  return { configured: true, pages: pages.map((p) => ({ id: p.id, slug: p.slug, status: 'private', parent: 'nexus-memory' })) };
}

async function fetchNotes(user) {
  let pages = [];
  let fromWp = [];
  let wordpress = { configured: wp.configured() };
  if (wp.configured()) {
    try {
      const got = await volumesFor(user);
      pages = got.pages.map((p) => ({ id: p.id, slug: p.slug, status: 'private' }));
      fromWp = got.pages.flatMap((p) => (Array.isArray(p.state?.notes) ? p.state.notes : []));
      wordpress = { configured: true, pages };
    } catch (e) { wordpress = { configured: true, error: String(e.message || e).slice(0, 200), pages: [] }; }
  }
  const blob = await listRecords('memory', { user, limit: 8000 }).catch(() => []);
  const seen = new Set(fromWp.map((n) => n.id).filter(Boolean));
  const notes = [...fromWp, ...blob.filter((b) => !seen.has(b.id))];
  notes.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));
  return { notes, pages, wordpress };
}

export async function loadNotebook(user) {
  const mine = await fetchNotes(user);
  const shared = user === SELF_USER ? { notes: [], pages: [] } : await fetchNotes(SELF_USER);
  return {
    notes: mine.notes,
    reflections: shared.notes,
    system: renderLearned(mine.notes, shared.notes),
    pages: [...(mine.pages || []), ...(shared.pages || [])],
    wordpress: mine.wordpress,
    persona: pickPersona(shared.notes) || pickPersona(mine.notes),
  };
}

export async function learnTurn(user, turn, { source = 'own-q' } = {}) {
  const userText = String(turn?.user || '');
  const asst = String(turn?.assistant || '');
  if (!userText.trim()) return { notes: [], skipped: 'empty' };
  if (SECRET_RE.test(userText) || SECRET_RE.test(asst)) return { notes: [], skipped: 'secret' };
  const mined = [];
  let via = null; let extract_error = null;
  try {
    const r = await complete([
      { role: 'system', content: LEARN },
      { role: 'user', content: `USER: ${userText.slice(0, 20000)}\nASSISTANT: ${asst.slice(0, 20000)}` },
    ], { json: true, timeoutMs: 25000, maxTokens: 1500 });
    via = r.via;
    for (const m of (r.data?.notes || r.data?.memories || [])) {
      if (!m || SECRET_RE.test(JSON.stringify(m))) continue;
      mined.push(m);
    }
  } catch (e) { extract_error = String(e.message || e).slice(0, 200); }
  mined.push({
    kind: 'episode', topic: 'conversation', importance: 'medium', tags: ['turn'],
    summary: userText.replace(/\s+/g, ' ').trim().slice(0, 8000),
    details: asst.slice(0, 20000),
  });
  const saved = [];
  for (const n of mined) {
    try { saved.push(await writeMemory(user, { ...n, source })); } catch { /* blank summary */ }
  }
  const wordpress = await appendNotes(user, saved).catch((e) => ({ configured: true, error: String(e.message || e).slice(0, 200), pages: [] }));
  return { notes: saved, via, extract_error, wordpress };
}
