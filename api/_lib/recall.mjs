// Per-visitor recall and learning, wired directly into the answer path.
// Fail-open: any error here returns "no memory" and the chat carries on.
import { blobStore, loadRecord, saveRecord } from "./private-store.mjs";

const MAX_FACTS_IN_PROMPT = 12;
const MAX_FACT_LEN = 240;
const MAX_STORED_FACTS = 200;

/** Read this visitor's facts. Returns [] for anonymous, new or invalid callers. */
export async function recallFor(code, secret, io = blobStore()) {
  try {
    const loaded = await loadRecord(io, code, secret);
    if (!loaded.record || loaded.create) return [];
    return (loaded.record.facts || []).slice(-MAX_FACTS_IN_PROMPT).map((f) => String(f).slice(0, MAX_FACT_LEN));
  } catch {
    return [];
  }
}

/** Build the extra system text. Empty string when there is nothing to add. */
export function memoryPreamble(facts) {
  if (!facts || !facts.length) return "";
  return (
    "\n\nWhat you already know about THIS visitor only (private to them, never mention other visitors, " +
    "use it naturally and do not recite it):\n" + facts.map((f) => `- ${f}`).join("\n")
  );
}

// Simple, explicit statements only. Nothing inferred, nothing sensitive stored.
const CLAIM = /\b(?:my name is|call me|i am called|i(?:'| a)m (?:a|an|the)|i work (?:at|on|as)|i live in|i(?:'| a)m from|i like|i love|i prefer|i(?:'| a)m building|i(?:'| a)m working on|remember that)\b/i;
const SENSITIVE = /\b(?:password|passcode|seed phrase|private key|secret key|api key|token|ssn|social security|credit card|card number|cvv)\b|\b[a-f0-9]{40,}\b|\b\d{9,}\b/i;

export function extractFacts(userText) {
  const out = [];
  for (const raw of String(userText || "").split(/(?<=[.!?\n])\s+/)) {
    const s = raw.trim().replace(/\s+/g, " ");
    if (s.length < 8 || s.length > MAX_FACT_LEN) continue;
    if (!CLAIM.test(s) || SENSITIVE.test(s)) continue;
    out.push(s);
    if (out.length >= 3) break;
  }
  return out;
}

/** Save new facts and one learning note. Never throws. */
export async function learnFrom(code, secret, userText, replyMeta, io = blobStore()) {
  try {
    const facts = extractFacts(userText);
    const loaded = await loadRecord(io, code, secret);
    if (!loaded.record) return { saved: false };
    const rec = loaded.record;
    const have = new Set((rec.facts || []).map((f) => String(f).toLowerCase()));
    const fresh = facts.filter((f) => !have.has(f.toLowerCase()));
    if (!fresh.length && !replyMeta) return { saved: false };
    rec.facts = [...(rec.facts || []), ...fresh].slice(-MAX_STORED_FACTS);
    if (replyMeta) {
      rec.evolve = [...(rec.evolve || []), { ts: Date.now(), engine: replyMeta.engine || "", model: replyMeta.model || "", learned: fresh.length }].slice(-200);
    }
    await saveRecord(io, code, rec);
    return { saved: true, facts: fresh.length };
  } catch {
    return { saved: false };
  }
}
