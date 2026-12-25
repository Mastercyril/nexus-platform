/** Generated from src/lib/nexus-identity.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
/**
 * Per-browser Nexus identity.
 * The code is the Nexus number (unguessable). The secret never goes to a model.
 * A new page session rotates sessionId. The code stays so this browser keeps its memory.
 */
const ID_KEY = "nexus.v22.identity";
const MIGRATED_KEY = "nexus.v22.migrated";
const LEGACY_SCOPES = {
    prefs: "nexus.v18.prefs",
    facts: "nexus.v18.facts",
    history: "nexus.v18.history",
    sessions: "nexus.v18.sessions",
    keys: "nexus.v18.keys",
    "wake.next": "nexus.v18.wake.next",
    "wake.seen": "nexus.v18.wake.seen",
    memory: "nexus.v21.memory.bank",
};
export function randomHex(bytes) {
    const buf = new Uint8Array(bytes);
    crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}
export function normalizeCode(code) {
    return String(code || "")
        .toLowerCase()
        .replace(/^nx-/, "")
        .replace(/[^a-f0-9]/g, "");
}
/** 128-bit code. Short hashes and 6-digit slots are rejected. */
export function isUnguessableCode(code) {
    return /^[a-f0-9]{32}$/.test(normalizeCode(code));
}
export function isSecret(secret) {
    return /^[a-f0-9]{64}$/i.test(String(secret || "").trim());
}
export function formatNexusNumber(code) {
    const hex = normalizeCode(code).slice(0, 32).toUpperCase();
    const groups = hex.match(/.{1,4}/g) || [];
    return groups.length ? `NX-${groups.join("-")}` : "NX";
}
export function userScopeKey(code, scope) {
    return `nexus.v22.u.${normalizeCode(code)}.${scope}`;
}
export function createIdentity() {
    return {
        code: randomHex(16),
        secret: randomHex(32),
        sessionId: randomHex(16),
    };
}
function storageGet(key) {
    try {
        return localStorage.getItem(key);
    }
    catch {
        return null;
    }
}
function storageSet(key, value) {
    try {
        localStorage.setItem(key, value);
    }
    catch {
        /* storage blocked */
    }
}
function storageRemove(key) {
    try {
        localStorage.removeItem(key);
    }
    catch {
        /* ignore */
    }
}
function readIdentity() {
    const raw = storageGet(ID_KEY);
    if (!raw)
        return null;
    try {
        const parsed = JSON.parse(raw);
        if (!isUnguessableCode(parsed.code || "") || !isSecret(parsed.secret || ""))
            return null;
        return {
            code: normalizeCode(parsed.code || ""),
            secret: String(parsed.secret).toLowerCase(),
            sessionId: String(parsed.sessionId || ""),
        };
    }
    catch {
        return null;
    }
}
function writeIdentity(id) {
    storageSet(ID_KEY, JSON.stringify(id));
    try {
        sessionStorage.setItem("nexus.v22.session", id.sessionId);
    }
    catch {
        /* sessionStorage missing */
    }
}
/** Copy this browser's old shared keys once, then drop them so a second code cannot see them. */
export function migrateLegacyLocal(code) {
    if (storageGet(MIGRATED_KEY) === "1")
        return;
    for (const [scope, legacy] of Object.entries(LEGACY_SCOPES)) {
        const prev = storageGet(legacy);
        const dest = userScopeKey(code, scope);
        if (prev && !storageGet(dest))
            storageSet(dest, prev);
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
export function ensureIdentity() {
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
export function nexusHeaders(id) {
    return {
        "Content-Type": "application/json",
        "X-Nexus-Code": id.code,
        "X-Nexus-Secret": id.secret,
    };
}
