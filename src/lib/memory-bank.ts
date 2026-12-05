/**
 * Client memory bank — local storage area for each person code.
 * Server/WordPress sync is optional and separate (wp-memory.ts).
 */

export type MemoryEntry = {
  id: string;
  title: string;
  body: string;
  ts: number;
  kind: "fact" | "note" | "convo";
};

export type MemoryBank = {
  version: 21;
  personCode: string;
  slot: number;
  facts: string[];
  entries: MemoryEntry[];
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

function emptyBank(personCode: string): MemoryBank {
  return {
    version: 21,
    personCode,
    slot: memorySlot(personCode),
    facts: [],
    entries: [],
    updatedAt: Date.now(),
  };
}

export function loadBank(): MemoryBank {
  const personCode = ensurePersonCode();
  try {
    const raw = localStorage.getItem(BANK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MemoryBank;
      if (parsed && parsed.version === 21) {
        // Re-bind to current person code if code changed
        if (parsed.personCode !== personCode) {
          return {
            ...parsed,
            personCode,
            slot: memorySlot(personCode),
            updatedAt: Date.now(),
          };
        }
        return {
          ...parsed,
          facts: Array.isArray(parsed.facts) ? parsed.facts.slice(-100) : [],
          entries: Array.isArray(parsed.entries) ? parsed.entries.slice(-200) : [],
        };
      }
    }
  } catch {
    /* ignore */
  }
  // Migrate legacy facts list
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
  return bank;
}

export function saveBank(bank: MemoryBank): MemoryBank {
  const next: MemoryBank = {
    ...bank,
    version: 21,
    slot: memorySlot(bank.personCode),
    facts: bank.facts.slice(-100),
    entries: bank.entries.slice(-200),
    updatedAt: Date.now(),
  };
  localStorage.setItem(BANK_KEY, JSON.stringify(next));
  // Keep legacy key in sync so older code paths still see facts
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

export function addEntry(bank: MemoryBank, entry: Omit<MemoryEntry, "id" | "ts"> & { id?: string; ts?: number }): MemoryBank {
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
  return saveBank({ ...bank, facts: [], entries: [] });
}

export function exportBankJson(bank: MemoryBank): string {
  return JSON.stringify(bank, null, 2);
}

export function factBlock(bank: MemoryBank): string {
  if (!bank.facts.length) return "";
  return `\n\nKnown facts about this person (memory bank slot ${bank.slot}):\n${bank.facts.map((f) => "- " + f).join("\n")}`;
}
