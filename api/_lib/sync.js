// Two-way sync between Nexus and clients (NexusApp on Android): push memories/skills, pull everything newer than `since`.
// Pushed memories go through writeMemory (dedupe/merge) and are tagged with their source.
import { listRecords, updateRecords } from './store.js';
import { writeMemory, effectiveStrength } from './memory.js';
import { skillsSince, upsertSkills } from './skills.js';
const clip = (s, n) => String(s ?? '').slice(0, n);
export const SECRET_RE = /(sk-|hf_|AIza|xai-|gsk_|ghp_|pplx-)[A-Za-z0-9_-]{12,}|\b\d{13,19}\b|password\s*[:=]/i;
export const validSource = (s) => /^[a-z0-9][a-z0-9._-]{1,30}$/.test(String(s || ''));
const changedAt = (m) => [m.last_reinforced, m.synced_at, m.ts].filter(Boolean).sort().pop() || '';
const view = (m) => ({ id: m.id, kind: m.kind, topic: m.topic, summary: m.summary, details: m.details, importance: m.importance, tags: m.tags || [], source: m.source, sources: m.sources || [m.source].filter(Boolean),
  strength: +effectiveStrength(m).toFixed(4), recall_count: m.recall_count || 0, ts: m.ts, updated: changedAt(m), ...(m.client_ids ? { client_ids: m.client_ids } : {}) });

export async function pull(user, since, { limit = 200 } = {}) {
  const d = since ? new Date(since) : null;
  if (d && isNaN(d.getTime())) throw Object.assign(new Error('since must be an ISO date'), { status: 400 });
  const sinceIso = d ? d.toISOString() : '';
  const mems = (await listRecords('memory', { user, limit: 500 })).filter((m) => !sinceIso || changedAt(m) > sinceIso).slice(0, limit).map(view);
  const skills = await skillsSince(sinceIso);
  return { memories: mems, skills };
}

export async function push(user, source, { memories = [], skills = [] } = {}) {
  const out = { memories: [], skills: [], rejected: [] };
  for (const [i, m] of (memories || []).slice(0, 100).entries()) {
    const client_id = clip(m?.client_id ?? m?.id, 80) || undefined;
    const summary = m?.summary || m?.content || m?.text || (m?.title && m?.content ? `${m.title}: ${m.content}` : '');
    const scan = `${summary} ${m?.details || ''} ${m?.topic || ''} ${(m?.tags || []).join(' ')}`; // text fields only (numeric ts/ids are fine)
    if (!summary || SECRET_RE.test(scan)) { out.rejected.push({ index: i, client_id, reason: summary ? 'looks like a secret' : 'summary required' }); continue; }
    const tags = [...(Array.isArray(m.tags) ? m.tags : []), 'src:' + source];
    const rec = await writeMemory(user, { kind: m.kind, topic: m.topic || m.category || m.title, summary: String(summary).slice(0, 600), details: m.details, importance: m.importance, tags: [...new Set(tags)], source });
    // mark provenance on the stored record (also on a merged duplicate)
    const ts = new Date().toISOString();
    await updateRecords('memory', user, (arr) => { const x = arr.find((r) => r.id === rec.id); if (!x) return undefined;
      x.sources = [...new Set([...(x.sources || [x.source].filter(Boolean)), source])].slice(0, 8);
      if (client_id) x.client_ids = { ...(x.client_ids || {}), [source]: client_id }; x.synced_at = ts; return arr; });
    out.memories.push({ client_id, id: rec.id, deduped: !!rec.deduped });
  }
  out.skills = await upsertSkills(skills, source);
  return out;
}
