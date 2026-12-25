/** Generated from src/lib/self-edit/engine.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
/**
 * Test-gated self-modification engine.
 * Serverless-safe: patches live in an in-memory versioned store.
 * Optional local filesystem writes only when NEXUS_SELF_EDIT_FS=1 and not on Vercel.
 */
import { parse } from "./qlang/parser.mjs";
import { API_CHAT_SYS, CHAMBER_SYS, GROK_BOT_SYS } from "./prompt-defaults.mjs";
import { REPLY_STYLE_RULE } from "./reply-style.mjs";
export const ALLOWED_MODULES = [
    "prompts/chamber",
    "prompts/grok-bot",
    "prompts/api-chat",
    "modules/qlang-lib",
];
const BANNED_BRANDS = ["puter", "tavus", "chatterbox", "hugging face", "huggingface", "perplexity"];
const SECRET_RE = /\b(sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z\-_]{20,}|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY|api[_-]?key\s*[:=]\s*['"][^'"]{8,}|Bearer\s+[A-Za-z0-9\-._~+/]+=*)\b/i;
const REQUIRED_PROMPT_PHRASES = [
    REPLY_STYLE_RULE,
    "claim_ceiling",
    "illegal",
    "child",
    "real-world harm",
];
const defaults = {
    "prompts/chamber": CHAMBER_SYS,
    "prompts/grok-bot": GROK_BOT_SYS,
    "prompts/api-chat": API_CHAT_SYS,
    "modules/qlang-lib": "let ready = 1\nready",
};
const store = new Map(Object.entries(defaults));
const history = [];
const audit = [];
let version = 1;
function log(action, ok, detail, module) {
    audit.push({ ts: Date.now(), action, module, ok, detail });
}
export function isAllowedModule(path) {
    return ALLOWED_MODULES.includes(path);
}
export function currentModule(path) {
    return store.get(path) || defaults[path];
}
export function currentPrompt(path, fallback) {
    return store.get(path) || fallback;
}
function safetyIssues(path, content) {
    const issues = [];
    if (!isAllowedModule(path))
        issues.push("path is outside the allowed module list");
    if (path.includes("..") || path.startsWith("/") || path.includes("\\"))
        issues.push("path traversal blocked");
    const low = content.toLowerCase();
    for (const brand of BANNED_BRANDS) {
        if (low.includes(brand))
            issues.push("banned third-party branding: " + brand);
    }
    if (SECRET_RE.test(content))
        issues.push("hardcoded secret or API key blocked");
    if (path.startsWith("prompts/")) {
        for (const phrase of REQUIRED_PROMPT_PHRASES) {
            if (!content.includes(phrase) && !(phrase === "claim_ceiling" && /claim[_ ]ceiling/i.test(content))) {
                issues.push("safety invariant missing: " + phrase);
            }
        }
        if (/greeting when it fits:\s*what's up/i.test(content) || /greeting:\s*what's up/i.test(content)) {
            issues.push("prompt reintroduces the What's up greeting instruction");
        }
    }
    return issues;
}
function isolatedCheck(path, content) {
    const issues = [];
    if (path === "modules/qlang-lib") {
        try {
            parse(content);
        }
        catch (e) {
            issues.push("QLang syntax check failed: " + (e instanceof Error ? e.message : String(e)));
        }
    }
    if (path.startsWith("prompts/") && content.trim().length < 40)
        issues.push("prompt is too short");
    return issues;
}
export function validatePatch(input) {
    const path = String(input.path || "");
    const content = String(input.content || "");
    const issues = [...safetyIssues(path, content)];
    if (isAllowedModule(path))
        issues.push(...isolatedCheck(path, content));
    const ok = issues.length === 0;
    log("validate", ok, ok ? "ok" : issues.join("; "), path);
    return { ok, issues, path, bytes: content.length };
}
export function proposePatch(input) {
    const check = validatePatch(input);
    log("propose", check.ok, String(input.reason || check.issues.join("; ") || "proposed"), check.path);
    return { ...check, proposed: check.ok, reason: String(input.reason || "") };
}
export function applyPatch(input) {
    const check = validatePatch(input);
    if (!check.ok || !isAllowedModule(check.path)) {
        return { ok: false, issues: check.issues };
    }
    const path = check.path;
    const previous = currentModule(path);
    history.push({ version, module: path, content: previous, ts: Date.now() });
    version += 1;
    store.set(path, String(input.content || ""));
    maybeWriteLocal(path, String(input.content || ""));
    log("apply", true, "applied version " + version, path);
    return { ok: true, version, module: path, previousBytes: previous.length };
}
export function rollbackPatch() {
    const snap = history.pop();
    if (!snap) {
        log("rollback", false, "no snapshot");
        return { ok: false, error: "No snapshot to roll back" };
    }
    store.set(snap.module, snap.content);
    version = snap.version;
    maybeWriteLocal(snap.module, snap.content);
    log("rollback", true, "restored version " + snap.version, snap.module);
    return { ok: true, version: snap.version, module: snap.module };
}
export function auditLog() {
    return audit.slice(-100);
}
export function selfEditStats() {
    return {
        version,
        modules: ALLOWED_MODULES.map((id) => ({ id, bytes: currentModule(id).length })),
        snapshots: history.length,
        audit: audit.length,
        store: "memory",
        filesystem_writes: localFsEnabled(),
    };
}
function localFsEnabled() {
    return process.env.NEXUS_SELF_EDIT_FS === "1" && !process.env.VERCEL;
}
function maybeWriteLocal(path, content) {
    if (!localFsEnabled())
        return;
    // Local-only escape hatch. Vercel never reaches this branch.
    void import("node:fs").then((fs) => {
        const dir = "var/self-edit";
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(`${dir}/${path.replace("/", "__")}.txt`, content);
    }).catch(() => null);
}
export function resetSelfEditForTest() {
    store.clear();
    for (const [k, v] of Object.entries(defaults))
        store.set(k, v);
    history.length = 0;
    audit.length = 0;
    version = 1;
}
