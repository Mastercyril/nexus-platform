/**
 * Per-browser Nexus identity.
 * The code is the Nexus number (unguessable). The secret never goes to a model.
 * A new page session rotates sessionId. The code stays so this browser keeps its memory.
 */

export type NexusIdentity = {
  code: string;
  secret: string;
  sessionId: string;
};

const ID_KEY = "nexus.v22.identity";
const MIGRATED_KEY = "nexus.v22.migrated";

const LEGACY_SCOPES: Record<string, string> = {
  prefs: "nexus.v18.prefs",
  facts: "nexus.v18.facts",
  history: "nexus.v18.history",
  sessions: "nexus.v18.sessions",
  keys: "nexus.v18.keys",
  "wake.next": "nexus.v18.wake.next",
  "wake.seen": "nexus.v18.wake.seen",
  memory: "nexus.v21.memory.bank",
};

export function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function normalizeCode(code: string): string {
  return String(code || "")
    .toLowerCase()
    .replace(/^nx-/, "")
    .replace(/[^a-f0-9]/g, "");
}

/** 128-bit code. Short hashes and 6-digit slots are rejected. */
export function isUnguessableCode(code: string): boolean {
  return /^[a-f0-9]{32}$/.test(normalizeCode(code));
}

export function isSecret(secret: string): boolean {
  return /^[a-f0-9]{64}$/i.test(String(secret || "").trim());
}

export function formatNexusNumber(code: string): string {
  const hex = normalizeCode(code).slice(0, 32).toUpperCase();
  const groups = hex.match(/.{1,4}/g) || [];
  return groups.length ? `NX-${groups.join("-")}` : "NX";
}

export function userScopeKey(code: string, scope: string): string {
  return `nexus.v22.u.${normalizeCode(code)}.${scope}`;
}

export function createIdentity(): NexusIdentity {
  return {
    code: randomHex(16),
    secret: randomHex(32),
    sessionId: randomHex(16),
  };
}

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage blocked */
  }
}

function storageRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function readIdentity(): NexusIdentity | null {
  const raw = storageGet(ID_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<NexusIdentity>;
    if (!isUnguessableCode(parsed.code || "") || !isSecret(parsed.secret || "")) return null;
    return {
      code: normalizeCode(parsed.code || ""),
      secret: String(parsed.secret).toLowerCase(),
      sessionId: String(parsed.sessionId || ""),
    };
  } catch {
    return null;
  }
}

function writeIdentity(id: NexusIdentity) {
  storageSet(ID_KEY, JSON.stringify(id));
  try {
    sessionStorage.setItem("nexus.v22.session", id.sessionId);
  } catch {
    /* sessionStorage missing */
  }
}

/** Copy this browser's old shared keys once, then drop them so a second code cannot see them. */
export function migrateLegacyLocal(code: string) {
  if (storageGet(MIGRATED_KEY) === "1") return;
  for (const [scope, legacy] of Object.entries(LEGACY_SCOPES)) {
    const prev = storageGet(legacy);
    const dest = userScopeKey(code, scope);
    if (prev && !storageGet(dest)) storageSet(dest, prev);
    storageRemove(legacy);
  }
  storageRemove("nexus.person.code");
  storageRemove("nexus.v18.facts");
  storageSet(MIGRATED_KEY, "1");
}

/**
 * Existing browser: keep the code, rotate the session.
 * New browser: crypto-random code + secret, then migrate local data into that code.
 */
export function ensureIdentity(): NexusIdentity {
  const existing = readIdentity();
  if (existing) {
    const next = { ...existing, sessionId: randomHex(16) };
    writeIdentity(next);
    return next;
  }
  const created = createIdentity();
  writeIdentity(created);
  migrateLegacyLocal(created.code);
  return created;
}

export function nexusHeaders(id: Pick<NexusIdentity, "code" | "secret">): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-Nexus-Code": id.code,
    "X-Nexus-Secret": id.secret,
  };
}
