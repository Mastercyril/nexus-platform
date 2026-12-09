/**
 * Client memory bank. Each Nexus number has its own local record.
 * Vectors are feature-hash embeddings (see vector-memory.ts). Offline-first.
 */

import { ensureIdentity, formatNexusNumber, isUnguessableCode, normalizeCode, userScopeKey } from "./nexus-identity.ts";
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
  version: 23;
  personCode: string;
  nexusNumber: string;
  slot: "private";
  facts: string[];
  entries: MemoryEntry[];
  vectors: VectorRecord[];
  updatedAt: number;
};

function bankKey(code: string) {
  return userScopeKey(code, "memory");
}

export function ensurePersonCode(): string {
  return formatNexusNumber(ensureIdentity().code);
}

function rebuildVectors(facts: string[], entries: MemoryEntry[]): VectorRecord[] {
  const items: { id: string; text: string; kind: VectorRecord["kind"]; ts?: number }[] = [];
  facts.forEach((fact, i) => items.push({ id: `fact-${i}-${fact.slice(0, 24)}`, text: fact, kind: "fact" }));
  for (const entry of entries) {
    items.push({ id: entry.id, text: `${entry.title}\n${entry.body}`, kind: entry.kind, ts: entry.ts });
  }
  return indexTexts(items);
}

function emptyBank(code: string): MemoryBank {
  const personCode = normalizeCode(code);
  return {
    version: 23,
    personCode,
    nexusNumber: formatNexusNumber(personCode),
    slot: "private",
    facts: [],
    entries: [],
    vectors: [],
    updatedAt: Date.now(),
  };
}

function codeOf(explicit?: string): string {
  if (explicit && isUnguessableCode(explicit)) return normalizeCode(explicit);
  return ensureIdentity().code;
}

export function loadBank(explicitCode?: string): MemoryBank {
  const personCode = codeOf(explicitCode);
  try {
    const raw = localStorage.getItem(bankKey(personCode));
    if (raw) {
      const parsed = JSON.parse(raw) as {
        version?: number;
        facts?: unknown;
        entries?: MemoryEntry[];
        vectors?: VectorRecord[];
      };
      if (parsed && (parsed.version === 21 || parsed.version === 22 || parsed.version === 23)) {
        const facts = Array.isArray(parsed.facts) ? (parsed.facts as string[]).slice(-100) : [];
        const entries = Array.isArray(parsed.entries) ? parsed.entries.slice(-200) : [];
        const needRebuild =
          !Array.isArray(parsed.vectors) ||
          parsed.vectors.length === 0 ||
          parsed.vectors.length !== facts.length + entries.length;
        const bank: MemoryBank = {
          version: 23,
          personCode,
          nexusNumber: formatNexusNumber(personCode),
          slot: "private",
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
  return emptyBank(personCode);
}

export function saveBank(bank: MemoryBank): MemoryBank {
  const personCode = isUnguessableCode(bank.personCode) ? normalizeCode(bank.personCode) : codeOf();
  const facts = bank.facts.slice(-100);
  const entries = bank.entries.slice(-200);
  const next: MemoryBank = {
    version: 23,
    personCode,
    nexusNumber: formatNexusNumber(personCode),
    slot: "private",
    facts,
    entries,
    vectors: rebuildVectors(facts, entries),
    updatedAt: Date.now(),
  };
  localStorage.setItem(bankKey(personCode), JSON.stringify(next));
  return next;
}

export function addFact(bank: MemoryBank, fact: string): MemoryBank {
  const line = fact.trim();
  if (!line) return bank;
  return saveBank({ ...bank, facts: [...bank.facts.filter((item) => item !== line), line].slice(-100) });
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
  return saveBank({ ...bank, entries: bank.entries.filter((entry) => entry.id !== id) });
}

export function clearBank(bank: MemoryBank): MemoryBank {
  return saveBank({ ...bank, facts: [], entries: [], vectors: [] });
}

export function exportBankJson(bank: MemoryBank): string {
  const { vectors: _vectors, ...rest } = bank;
  return JSON.stringify({ ...rest, vectorCount: bank.vectors?.length || 0 }, null, 2);
}

export function factBlock(bank: MemoryBank): string {
  if (!bank.facts.length) return "";
  return `\n\nKnown facts about this person:\n${bank.facts.map((fact) => "- " + fact).join("\n")}`;
}

export function recallForQuery(bank: MemoryBank, query: string, k = 6): SearchHit[] {
  const records =
    bank.vectors?.length === bank.facts.length + bank.entries.length
      ? bank.vectors
      : rebuildVectors(bank.facts, bank.entries);
  return searchVectors(query, records, k, 0.06);
}

export function memoryContextForPrompt(bank: MemoryBank, query: string): string {
  const total = bank.facts.length + bank.entries.length;
  if (total === 0) return "";
  if (total <= 8) {
    return [factBlock(bank), ...bank.entries.map((entry) => `Prior memory — ${entry.title}:\n${entry.body}`)]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 1800);
  }
  const hits = recallForQuery(bank, query, 6);
  const vec = vectorContextBlock(hits);
  if (vec) return vec;
  return factBlock({ ...bank, facts: bank.facts.slice(-6) });
}

export { embed, searchVectors };
export type { SearchHit, VectorRecord };
