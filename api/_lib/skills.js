// Skills (cerebellum): NexusApp default skills + skills synced from clients (Android) or added in Nexus.
// Stored in the KV store (nexus/kv/skills.json) as {items:[...]}; each item carries source + updated.
import { kvGet, kvUpdate } from './store.js';
import { DEFAULT_SKILLS } from './gemini.js';
const clip = (s, n) => String(s ?? '').slice(0, n);
export const skillId = (s) => clip(s.id || String(s.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), 64);
export function normalizeSkill(s = {}, source = 'nexus') {
  const id = skillId(s); const name = clip(s.name, 120).trim(); const prompt = clip(s.prompt || s.systemPromptInjection, 2000).trim();
  if (!id || !name || !prompt) return null;
  const triggers = (Array.isArray(s.triggers) ? s.triggers : Array.isArray(s.triggerKeywords) ? s.triggerKeywords : []).map((t) => clip(t, 40).toLowerCase()).filter(Boolean).slice(0, 20);
  const prof = Number(s.proficiency ?? s.proficiencyScore); const enabled = s.enabled ?? s.isEnabled;
  return { id, name, category: clip(s.category || 'General', 60), description: clip(s.description, 600), prompt, triggers, proficiency: Number.isFinite(prof) ? Math.max(0, Math.min(0.999, prof)) : 0.8, enabled: enabled !== false, source: clip(s.source || source, 60) };
}
export async function listSkills({ includeDisabled = false } = {}) {
  const stored = (await kvGet('skills', { items: [] }))?.items || [];
  const byId = new Map(DEFAULT_SKILLS.map((d) => [d.id, { ...d, enabled: true, source: 'nexusapp-default', updated: '1970-01-01T00:00:00.000Z' }]));
  for (const s of stored) byId.set(s.id, s);
  return [...byId.values()].filter((s) => includeDisabled || s.enabled !== false);
}
export async function skillsSince(since) { const all = await listSkills({ includeDisabled: true }); return since ? all.filter((s) => (s.updated || '') > since) : all; }
export async function upsertSkills(items, source) {
  const ts = new Date().toISOString(); const out = [];
  const norm = (items || []).slice(0, 50).map((s) => normalizeSkill(s, source)).filter(Boolean);
  if (!norm.length) return out;
  await kvUpdate('skills', (cur) => {
    const arr = [...(cur?.items || [])];
    for (const n of norm) { const i = arr.findIndex((x) => x.id === n.id); const rec = { ...(i >= 0 ? arr[i] : {}), ...n, updated: ts }; if (i >= 0) arr[i] = rec; else arr.push(rec); out.push({ id: n.id, created: i < 0 }); }
    return { items: arr.slice(-200) };
  }, { items: [] });
  return out;
}
