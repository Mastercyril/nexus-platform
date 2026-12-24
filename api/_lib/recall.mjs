// Per-visitor recall, neural-inspired auto-linked thread graph, and learning.
// Fail-open: any error here returns "no memory" and the chat carries on.
import { blobStore, loadRecord, saveRecord } from "./private-store.mjs";
import {
  DEFAULT_MIN_RETENTION,
  VISITOR_CLAIM_CEILING,
  factText,
  isClaimCeilingPresent,
  normalizeStoredFact,
  retentionScore,
  sha256Id,
} from "./claim-ceiling-memory.mjs";
import { routeMemory } from "./negentropy-router.mjs";

const MAX_FACTS_IN_PROMPT = 12;
const MAX_FACT_LEN = 240;
const MAX_STORED_FACTS = 200;
const MAX_STORED_THREADS = 60;

const STOP = new Set(
  "a an the is are was were be been being and or but if then so of to in on for with at by from as it this that these those i you he she we they my your our their what how why when where can could would should do does did have has had will just about into over after".split(" "),
);

// Simple, explicit statements only. Nothing inferred, nothing sensitive stored.
const CLAIM = /\b(?:my name is|call me|i am called|i(?:'| a)m (?:a|an|the)|i work (?:at|on|as)|i live in|i(?:'| a)m from|i like|i love|i prefer|i(?:'| a)m building|i(?:'| a)m working on|remember that)\b/i;
const SENSITIVE = /\b(?:password|passcode|seed phrase|private key|secret key|api key|token|ssn|social security|credit card|card number|cvv)\b|\b[a-f0-9]{40,}\b|\b\d{9,}\b/i;

export function shannonEntropy(str) {
  const s = String(str || "");
  if (!s.length) return 0;
  const freq = new Map();
  for (const ch of s) freq.set(ch, (freq.get(ch) || 0) + 1);
  let h = 0;
  for (const count of freq.values()) {
    const p = count / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

export function looksLikeSecret(text) {
  const s = String(text || "");
  if (SENSITIVE.test(s)) return true;
  for (const tok of s.split(/\s+/)) {
    const clean = tok.replace(/^[^a-zA-Z0-9_-]+|[^a-zA-Z0-9_-]+$/g, "");
    if (clean.length >= 24 && shannonEntropy(clean) >= 4.2) return true;
  }
  return false;
}

export function extractConcepts(text) {
  const words = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
  return [...new Set(words)].slice(0, 12);
}

/** Auto-link a new thread node to related earlier threads for this visitor. */
export function linkThreads(existing, newConcepts) {
  if (!Array.isArray(existing) || !newConcepts.length) return [];
  const set = new Set(newConcepts);
  return existing
    .map((node) => {
      const overlap = (node.concepts || []).filter((c) => set.has(c)).length;
      return { id: node.id, overlap };
    })
    .filter((x) => x.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 3)
    .map((x) => x.id);
}

function metaMap(record) {
  const raw = record?.factMeta;
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

function factRelevance(text, prompt) {
  const concepts = new Set(extractConcepts(prompt));
  if (!concepts.size) return 0;
  return extractConcepts(text).filter((c) => concepts.has(c)).length;
}

/**
 * Gate stored facts through claim ceilings and entropy-weighted retention.
 * Legacy string facts receive a visitor claim ceiling and a SHA-256 content ID.
 * Empty ceilings are quarantined and never returned for prompt injection.
 */
export function gatedFactsFromRecord(record, { prompt = "", now = Date.now(), minRetention = DEFAULT_MIN_RETENTION } = {}) {
  const facts = Array.isArray(record?.facts) ? record.facts : [];
  const meta = metaMap(record);
  const active = [];
  const quarantined = [];
  for (const raw of facts) {
    const text = factText(raw);
    if (!text) continue;
    const keyHint = sha256Id(text, text, "visitor");
    const entry = normalizeStoredFact(raw, meta[keyHint] || meta[text] || {}, { now });
    if (!entry) continue;
    const storedMeta = meta[entry.entry_id] || meta[keyHint] || {};
    if (storedMeta.topic_hits) entry.topic_hits = { ...storedMeta.topic_hits };
    if (storedMeta.created_at) {
      entry.created_at = storedMeta.created_at;
      entry.age_days = Math.max(0, (now - storedMeta.created_at) / 86400000);
    }
    if (!isClaimCeilingPresent(entry.claim_ceiling)) {
      quarantined.push(entry);
      continue;
    }
    const retention = retentionScore(entry);
    if (retention < minRetention) continue;
    const relevance = factRelevance(entry.text, prompt);
    active.push({
      ...entry,
      retention,
      relevance,
      score: (relevance + 0.01) * retention,
    });
  }
  if (prompt) active.sort((a, b) => b.score - a.score || (b.created_at || 0) - (a.created_at || 0));
  const picked = prompt ? active.slice(0, MAX_FACTS_IN_PROMPT) : active.slice(-MAX_FACTS_IN_PROMPT);
  const route = routeMemory(picked.map((e) => ({ relevance: e.relevance, score: e.score })));
  return {
    facts: picked.map((e) => String(e.text).slice(0, MAX_FACT_LEN)),
    entries: picked,
    quarantined,
    route,
  };
}

function ensureFactMeta(record, text, now = Date.now()) {
  const meta = { ...metaMap(record) };
  const contentId = sha256Id(text, text, "visitor");
  if (!meta[contentId]) {
    meta[contentId] = {
      content_id: contentId,
      claim_ceiling: VISITOR_CLAIM_CEILING,
      created_at: now,
      topic: "visitor",
      topic_hits: { visitor: 1 },
      source: "visitor",
    };
  } else if (!isClaimCeilingPresent(meta[contentId].claim_ceiling)) {
    meta[contentId] = { ...meta[contentId], claim_ceiling: VISITOR_CLAIM_CEILING };
  }
  record.factMeta = meta;
  return meta[contentId];
}

function recordFactHits(record, entries, prompt) {
  const meta = { ...metaMap(record) };
  const topic = extractConcepts(prompt)[0] || "visitor";
  for (const entry of entries || []) {
    const id = entry.entry_id;
    const row = meta[id] || {
      content_id: id,
      claim_ceiling: entry.claim_ceiling || VISITOR_CLAIM_CEILING,
      created_at: entry.created_at || Date.now(),
      topic: "visitor",
      topic_hits: { visitor: 1 },
      source: "visitor",
    };
    const hits = { ...(row.topic_hits || { visitor: 1 }) };
    hits[topic] = (hits[topic] || 0) + 1;
    meta[id] = { ...row, topic_hits: hits };
  }
  record.factMeta = meta;
}

/** Read this visitor's facts. Returns [] for anonymous, new or invalid callers. */
export async function recallFor(code, secret, io = blobStore()) {
  try {
    const loaded = await loadRecord(io, code, secret);
    if (!loaded.record || loaded.create) return [];
    return gatedFactsFromRecord(loaded.record).facts;
  } catch {
    return [];
  }
}

/** Read this visitor's facts AND top auto-linked past threads matching this prompt. */
export async function recallGraphFor(code, secret, prompt, io = blobStore()) {
  try {
    const loaded = await loadRecord(io, code, secret);
    if (!loaded.record || loaded.create) {
      return { facts: [], linkedThreads: [], uncertain: false, negentropy: 0, quarantined: 0 };
    }
    const gated = gatedFactsFromRecord(loaded.record, { prompt });
    const threads = Array.isArray(loaded.record.threads) ? loaded.record.threads : [];
    const concepts = new Set(extractConcepts(prompt));
    const scored = threads
      .map((t) => {
        const direct = (t.concepts || []).filter((c) => concepts.has(c)).length;
        return { node: t, score: direct };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || (b.node.ts || 0) - (a.node.ts || 0))
      .slice(0, 3);
    const linkedThreads = scored.map((x) => String(x.node.summary || "").slice(0, MAX_FACT_LEN)).filter(Boolean);
    if (gated.entries.length) {
      try {
        recordFactHits(loaded.record, gated.entries, prompt);
        await saveRecord(io, code, loaded.record);
      } catch {
        /* hit accounting is best effort */
      }
    }
    return {
      facts: gated.facts,
      linkedThreads,
      uncertain: Boolean(gated.route.uncertain),
      negentropy: gated.route.negentropy,
      quarantined: gated.quarantined.length,
    };
  } catch {
    return { facts: [], linkedThreads: [], uncertain: false, negentropy: 0, quarantined: 0 };
  }
}

/** Build the extra system text. Empty string when there is nothing to add. */
export function memoryPreamble(facts, linkedThreads = [], options = {}) {
  const parts = [];
  if (options?.uncertain) {
    const j = Number(options.negentropy);
    const shown = Number.isFinite(j) ? j.toFixed(3) : "low";
    parts.push(
      "Memory match uncertain: normalized negentropy " + shown +
      " is below 0.25. Treat recalled facts as low-confidence context.",
    );
  }
  if (facts && facts.length) {
    parts.push(
      "What you already know about THIS visitor only (private to them, never mention other visitors, " +
      "use it naturally and do not recite it):\n" + facts.map((f) => `- ${f}`).join("\n"),
    );
  }
  if (linkedThreads && linkedThreads.length) {
    parts.push(
      "Connected earlier threads for THIS visitor (auto-linked memory graph):\n" +
      linkedThreads.map((t) => `- ${t}`).join("\n"),
    );
  }
  if (!parts.length) return "";
  // Wrap recalled memory in explicit data delimiters and enforce a ~1,200-token (~4,800-char) budget
  return "\n\n<recalled_context>\n" + parts.join("\n\n").slice(0, 4800) + "\n</recalled_context>";
}

export function extractFacts(userText) {
  const out = [];
  for (const raw of String(userText || "").split(/(?<=[.!?\n])\s+/)) {
    const s = raw.trim().replace(/\s+/g, " ");
    if (s.length < 8 || s.length > MAX_FACT_LEN) continue;
    if (!CLAIM.test(s) || looksLikeSecret(s)) continue;
    out.push(s);
    if (out.length >= 3) break;
  }
  return out;
}

/** Save new facts, auto-linked thread node, and one learning note. Never throws. */
export async function learnFrom(code, secret, userText, replyMeta, io = blobStore()) {
  try {
    const facts = extractFacts(userText);
    const loaded = await loadRecord(io, code, secret);
    if (!loaded.record) return { saved: false };
    const rec = loaded.record;
    const have = new Set((rec.facts || []).map((f) => factText(f).toLowerCase()));
    const fresh = facts.filter((f) => !have.has(f.toLowerCase()));
    if (!fresh.length && !replyMeta) return { saved: false };
    rec.facts = [...(rec.facts || []), ...fresh].slice(-MAX_STORED_FACTS);
    const now = Date.now();
    for (const line of rec.facts) ensureFactMeta(rec, factText(line), now);

    const cleanPrompt = String(userText || "").replace(/\s+/g, " ").trim();
    if (cleanPrompt.length >= 12 && !looksLikeSecret(cleanPrompt)) {
      const threads = Array.isArray(rec.threads) ? rec.threads : [];
      const concepts = extractConcepts(cleanPrompt);
      if (concepts.length) {
        const links = linkThreads(threads, concepts);
        const node = {
          id: `t-${Date.now().toString(36)}`,
          ts: Date.now(),
          summary: cleanPrompt.slice(0, 180),
          concepts,
          links,
          entity: replyMeta?.qgenesis?.entity || "NEXUS",
        };
        rec.threads = [...threads, node].slice(-MAX_STORED_THREADS);
      }
    }

    if (replyMeta) {
      rec.evolve = [
        ...(rec.evolve || []),
        {
          ts: Date.now(),
          engine: replyMeta.engine || "",
          model: replyMeta.model || "",
          entity: replyMeta.qgenesis?.entity || "",
          learned: fresh.length,
        },
      ].slice(-200);
    }
    await saveRecord(io, code, rec);
    return { saved: true, facts: fresh.length };
  } catch {
    return { saved: false };
  }
}

export { sha256Id, VISITOR_CLAIM_CEILING };
