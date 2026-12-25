// @ts-nocheck
/**
 * Runtime v22 claim-ceiling memory (Node port of claim_ceiling_memory.py).
 *
 * - SHA-256 content-addressed IDs: SHA256(title\\ninsight\\nsource)
 * - Claim-ceiling gate: empty ceilings are quarantined, or rejected in strict mode
 * - Shannon-entropy-weighted retention: W0 * exp(-lambda * (1 + H_norm) * age_days)
 */
import { createHash } from "node:crypto";

export const DEFAULT_DECAY_RATE = 0.05;
export const DEFAULT_MIN_RETENTION = 0.25;
export const VISITOR_CLAIM_CEILING =
  "Visitor-stated fact grounded in this conversation only; does not prove anything beyond that statement.";

export function sha256Id(title, insight, source) {
  const payload = `${String(title ?? "").trim()}\n${String(insight ?? "").trim()}\n${String(source ?? "").trim()}`;
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

export function isClaimCeilingPresent(ceiling) {
  return String(ceiling ?? "").trim().length > 0;
}

/** Shannon entropy H(p) in bits for a non-negative count dictionary. */
export function distributionEntropyBits(counts) {
  const values = counts && typeof counts === "object" ? Object.values(counts) : [];
  const positive = values.map((c) => Number(c)).filter((c) => Number.isFinite(c) && c > 0);
  const total = positive.reduce((s, c) => s + c, 0);
  if (total === 0 || positive.length <= 1) return 0;
  return -positive.reduce((h, c) => {
    const p = c / total;
    return h + p * Math.log2(p);
  }, 0);
}

export function normalizedTopicEntropy(topicHits) {
  const hits = topicHits && typeof topicHits === "object" ? topicHits : {};
  const nTopics = Object.values(hits).filter((c) => Number(c) > 0).length;
  if (nTopics <= 1) return 0;
  return distributionEntropyBits(hits) / Math.log2(nTopics);
}

/**
 * Entropy-weighted retention in [0, inf). Focused topic-hit distributions
 * (low normalized Shannon entropy) decay more slowly than flat, noisy ones.
 */
export function retentionScore(entry, decayRate = DEFAULT_DECAY_RATE) {
  const age = Math.max(0, Number(entry?.age_days) || 0);
  const base = Number.isFinite(Number(entry?.base_weight)) ? Number(entry.base_weight) : 1;
  const rate = Number.isFinite(Number(decayRate)) ? Number(decayRate) : DEFAULT_DECAY_RATE;
  const normEntropy = normalizedTopicEntropy(entry?.topic_hits);
  const effectiveDecay = rate * (1 + normEntropy);
  return base * Math.exp(-effectiveDecay * age);
}

export function createMemoryEntry({
  title,
  topic,
  insight,
  claim_ceiling,
  source = "",
  age_days = 0,
  topic_hits,
  base_weight = 1,
} = {}) {
  const cleanedCeiling = String(claim_ceiling ?? "").trim();
  const cleanedTitle = String(title ?? "").trim();
  const cleanedInsight = String(insight ?? "").trim();
  const cleanedSource = String(source ?? "").trim();
  const cleanedTopic = String(topic ?? "").trim();
  const hits = topic_hits && typeof topic_hits === "object" ? { ...topic_hits } : { [cleanedTopic || "memory"]: 1 };
  return {
    entry_id: sha256Id(cleanedTitle, cleanedInsight, cleanedSource),
    title: cleanedTitle,
    topic: cleanedTopic,
    insight: cleanedInsight,
    claim_ceiling: cleanedCeiling,
    source: cleanedSource,
    age_days: Number(age_days) || 0,
    topic_hits: hits,
    base_weight: Number.isFinite(Number(base_weight)) ? Number(base_weight) : 1,
    status: cleanedCeiling ? "active" : "quarantined",
  };
}

export class ClaimCeilingMemory {
  constructor({ strict = false, decayRate = DEFAULT_DECAY_RATE } = {}) {
    this.strict = Boolean(strict);
    this.decayRate = decayRate;
    this.active = new Map();
    this.quarantined = new Map();
  }

  ingest({
    title,
    topic,
    insight,
    claim_ceiling,
    source = "",
    age_days = 0,
    topic_hits,
    base_weight = 1,
  } = {}) {
    const entry = createMemoryEntry({
      title,
      topic,
      insight,
      claim_ceiling,
      source,
      age_days,
      topic_hits,
      base_weight,
    });
    if (entry.status === "quarantined" && this.strict) {
      throw new Error(`Card '${entry.title}' rejected: missing required claim_ceiling`);
    }
    if (entry.status === "active") this.active.set(entry.entry_id, entry);
    else this.quarantined.set(entry.entry_id, entry);
    return entry;
  }

  recordHit(entryId, topic) {
    const entry = this.active.get(entryId);
    if (!entry) throw new Error(`Active entry not found: ${entryId}`);
    const key = String(topic || entry.topic || "memory");
    entry.topic_hits[key] = (entry.topic_hits[key] || 0) + 1;
  }

  prune(minRetention = DEFAULT_MIN_RETENTION) {
    const removed = [];
    for (const [entryId, entry] of [...this.active.entries()]) {
      if (retentionScore(entry, this.decayRate) < minRetention) {
        this.active.delete(entryId);
        removed.push(entryId);
      }
    }
    return removed;
  }

  stats() {
    return {
      active_count: this.active.size,
      quarantined_count: this.quarantined.size,
    };
  }
}

/** Normalize a stored visitor fact (legacy string or structured object). */
export function normalizeStoredFact(raw, meta = {}, { source = "visitor", now = Date.now() } = {}) {
  const structured = raw && typeof raw === "object" && !Array.isArray(raw);
  const text = structured
    ? String(raw.text || raw.fact || raw.insight || "").trim()
    : String(raw ?? "").trim();
  if (!text) return null;
  const stored = meta && typeof meta === "object" ? meta : {};
  const ceilingRaw = structured && "claim_ceiling" in raw ? raw.claim_ceiling : stored.claim_ceiling;
  const ceiling = ceilingRaw == null || String(ceilingRaw).trim() === ""
    ? (structured && "claim_ceiling" in raw ? "" : VISITOR_CLAIM_CEILING)
    : String(ceilingRaw).trim();
  const title = structured ? String(raw.title || text).trim() : text;
  const insight = structured ? String(raw.insight || text).trim() : text;
  const src = structured ? String(raw.source || stored.source || source).trim() : String(stored.source || source);
  const created = Number(stored.created_at || (structured ? raw.created_at : 0)) || now;
  const ageDays = Math.max(0, (now - created) / 86400000);
  const topic = structured ? String(raw.topic || stored.topic || "visitor") : String(stored.topic || "visitor");
  const topicHits = stored.topic_hits || (structured ? raw.topic_hits : null) || { [topic]: 1 };
  const entry = createMemoryEntry({
    title,
    topic,
    insight,
    claim_ceiling: ceiling,
    source: src,
    age_days: ageDays,
    topic_hits: topicHits,
    base_weight: stored.base_weight ?? 1,
  });
  entry.text = text;
  entry.created_at = created;
  if (stored.content_id && stored.content_id === entry.entry_id) entry.entry_id = stored.content_id;
  return entry;
}

export function factText(raw) {
  if (raw && typeof raw === "object") return String(raw.text || raw.fact || raw.insight || "").trim();
  return String(raw ?? "").trim();
}
