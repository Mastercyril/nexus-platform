/**
 * Client memory bank — local storage + vector index per person code.
 * Vectors are feature-hash embeddings (see vector-memory.ts). Offline-first.
 */

import {
  embed,
  indexTexts,
  searchVectors,
  vectorContextBlock,
  type VectorRecord,
  type SearchHit,
} from "./vector-memory.ts";

export type MemoryEntry = {
  id: string;
  title: string;
  body: string;
  ts: number;
  kind: "fact" | "note" | "convo";
};

export type MemoryBank = {
  version: 22;
  personCode: string;
  slot: number;
  facts: string[];
  entries: MemoryEntry[];
  /** Cached vectors for facts + entries (rebuilt if missing). */
  vectors: VectorRecord[];
  updatedAt: number;
};

const BANK_KEY = "nexus.v21.memory.bank";
const PERSON_KEY = "nexus.person.code";
const LEGACY_FACTS = "nexus.v18.facts";

export function memorySlot(personCode: string): number {
  const s = String(personCode || "guest").trim() || "guest";
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 900000 + 100000;
}

export function ensurePersonCode(): string {
  if (typeof localStorage === "undefined") return "guest";
  let c = localStorage.getItem(PERSON_KEY) || "";
  if (!c) {
    const word = ["amber", "ember", "quartz", "cobalt", "violet", "lumen"][Math.floor(Math.random() * 6)];
    c = `qsam-${word}-${Math.floor(1000 + Math.random() * 9000)}`;
    localStorage.setItem(PERSON_KEY, c);
  }
  return c;
}

function rebuildVectors(facts: string[], entries: MemoryEntry[]): VectorRecord[] {
  const items: { id: string; text: string; kind: VectorRecord["kind"]; ts?: number }[] = [];
  facts.forEach((f, i) => items.push({ id: `fact-${i}-${f.slice(0, 24)}`, text: f, kind: "fact" }));
  for (const e of entries) {
    items.push({ id: e.id, text: `${e.title}\n${e.body}`, kind: e.kind, ts: e.ts });
  }
  return indexTexts(items);
}

function emptyBank(personCode: string): MemoryBank {
  return {
    version: 22,
    personCode,
    slot: memorySlot(personCode),
    facts: [],
    entries: [],
    vectors: [],
    updatedAt: Date.now(),
  };
}

export function loadBank(): MemoryBank {
  const personCode = ensurePersonCode();
  try {
    const raw = localStorage.getItem(BANK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        version?: number;
        facts?: unknown;
        entries?: MemoryEntry[];
        vectors?: VectorRecord[];
        personCode?: string;
      };
      if (parsed && (parsed.version === 21 || parsed.version === 22)) {
        const facts = Array.isArray(parsed.facts) ? parsed.facts.slice(-100) : [];
        const entries = Array.isArray(parsed.entries) ? parsed.entries.slice(-200) : [];
        const needRebuild =
          !Array.isArray(parsed.vectors) ||
          parsed.vectors.length === 0 ||
          parsed.vectors.length !== facts.length + entries.length ||
          parsed.personCode !== personCode;
        const bank: MemoryBank = {
          version: 22,
          personCode,
          slot: memorySlot(personCode),
          facts,
          entries,
          vectors: needRebuild ? rebuildVectors(facts, entries) : (parsed.vectors as VectorRecord[]),
          updatedAt: Date.now(),
        };
        if (needRebuild) saveBank(bank);
        return bank;
      }
    }
  } catch {
    /* ignore */
  }
  let facts: string[] = [];
  try {
    const legacy = localStorage.getItem(LEGACY_FACTS);
    if (legacy) {
      const arr = JSON.parse(legacy) as string[];
      if (Array.isArray(arr)) facts = arr.slice(-100);
    }
  } catch {
    /* ignore */
  }
  const bank = emptyBank(personCode);
  bank.facts = facts;
  bank.vectors = rebuildVectors(facts, []);
  return bank;
}

export function saveBank(bank: MemoryBank): MemoryBank {
  const facts = bank.facts.slice(-100);
  const entries = bank.entries.slice(-200);
  const next: MemoryBank = {
    version: 22,
    personCode: bank.personCode,
    slot: memorySlot(bank.personCode),
    facts,
    entries,
    vectors: rebuildVectors(facts, entries),
    updatedAt: Date.now(),
  };
  localStorage.setItem(BANK_KEY, JSON.stringify(next));
  localStorage.setItem(LEGACY_FACTS, JSON.stringify(next.facts));
  localStorage.setItem(PERSON_KEY, next.personCode);
  return next;
}

export function addFact(bank: MemoryBank, fact: string): MemoryBank {
  const line = fact.trim();
  if (!line) return bank;
  return saveBank({ ...bank, facts: [...bank.facts.filter((f) => f !== line), line].slice(-100) });
}

export function removeFact(bank: MemoryBank, index: number): MemoryBank {
  return saveBank({ ...bank, facts: bank.facts.filter((_, i) => i !== index) });
}

export function addEntry(
  bank: MemoryBank,
  entry: Omit<MemoryEntry, "id" | "ts"> & { id?: string; ts?: number },
): MemoryBank {
  const row: MemoryEntry = {
    id: entry.id || Math.random().toString(36).slice(2, 10),
    title: entry.title.slice(0, 120),
    body: entry.body.slice(0, 8000),
    kind: entry.kind || "note",
    ts: entry.ts || Date.now(),
  };
  return saveBank({ ...bank, entries: [row, ...bank.entries].slice(0, 200) });
}

export function removeEntry(bank: MemoryBank, id: string): MemoryBank {
  return saveBank({ ...bank, entries: bank.entries.filter((e) => e.id !== id) });
}

export function clearBank(bank: MemoryBank): MemoryBank {
  return saveBank({ ...bank, facts: [], entries: [], vectors: [] });
}

export function exportBankJson(bank: MemoryBank): string {
  // Export without full float vectors for readability (rebuilt on import/load)
  const { vectors: _v, ...rest } = bank;
  return JSON.stringify({ ...rest, vectorCount: bank.vectors?.length || 0 }, null, 2);
}

/** All facts as a block (legacy full dump — prefer recallForQuery for large banks). */
export function factBlock(bank: MemoryBank): string {
  if (!bank.facts.length) return "";
  return `\n\nKnown facts about this person (memory bank slot ${bank.slot}):\n${bank.facts.map((f) => "- " + f).join("\n")}`;
}

/** Vector retrieval: top-k memories relevant to this query. */
export function recallForQuery(bank: MemoryBank, query: string, k = 6): SearchHit[] {
  const records =
    bank.vectors?.length === bank.facts.length + bank.entries.length
      ? bank.vectors
      : rebuildVectors(bank.facts, bank.entries);
  return searchVectors(query, records, k, 0.06);
}

/** Prompt block: vector hits + always include if bank is small. */
export function memoryContextForPrompt(bank: MemoryBank, query: string): string {
  const total = bank.facts.length + bank.entries.length;
  if (total === 0) return "";
  if (total <= 8) {
    // Small bank: send everything
    return [
      factBlock(bank),
      ...bank.entries.map(e => `Prior memory — ${e.title}:\n${e.body}`),
    ].filter(Boolean).join("\n\n").slice(0, 1800);
  }
  const hits = recallForQuery(bank, query, 6);
  const vec = vectorContextBlock(hits, bank.slot);
  if (vec) return vec;
  // Fallback if scores are weak: top recent facts
  return factBlock({ ...bank, facts: bank.facts.slice(-6) });
}

export { embed, searchVectors };
export type { SearchHit, VectorRecord };
