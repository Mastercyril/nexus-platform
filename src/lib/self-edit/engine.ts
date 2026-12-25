/**
 * Test-gated self-modification engine.
 * Serverless-safe: patches live in an in-memory versioned store.
 * Optional local filesystem writes only when NEXUS_SELF_EDIT_FS=1 and not on Vercel.
 */

import { parse } from "../qlang/parser.ts";
import { API_CHAT_SYS, CHAMBER_SYS, GROK_BOT_SYS } from "../prompts.ts";
import { REPLY_STYLE_RULE } from "../reply-style.ts";

export const ALLOWED_MODULES = [
  "prompts/chamber",
  "prompts/grok-bot",
  "prompts/api-chat",
  "modules/qlang-lib",
] as const;

export type AllowedModule = (typeof ALLOWED_MODULES)[number];

const BANNED_BRANDS = ["puter", "tavus", "chatterbox", "hugging face", "huggingface", "perplexity"];
const SECRET_RE =
  /\b(sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z\-_]{20,}|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY|api[_-]?key\s*[:=]\s*['"][^'"]{8,}|Bearer\s+[A-Za-z0-9\-._~+/]+=*)\b/i;

const REQUIRED_PROMPT_PHRASES = [
  REPLY_STYLE_RULE,
  "claim_ceiling",
  "illegal",
  "child",
  "real-world harm",
];

type Snapshot = { version: number; module: AllowedModule; content: string; ts: number };
type Audit = { ts: number; action: string; module?: string; ok: boolean; detail: string };

const defaults: Record<AllowedModule, string> = {
  "prompts/chamber": CHAMBER_SYS,
  "prompts/grok-bot": GROK_BOT_SYS,
  "prompts/api-chat": API_CHAT_SYS,
  "modules/qlang-lib": "let ready = 1\nready",
};

const store = new Map<AllowedModule, string>(Object.entries(defaults) as [AllowedModule, string][]);
const history: Snapshot[] = [];
const audit: Audit[] = [];
let version = 1;

function log(action: string, ok: boolean, detail: string, module?: string) {
  audit.push({ ts: Date.now(), action, module, ok, detail });
}

export function isAllowedModule(path: string): path is AllowedModule {
  return (ALLOWED_MODULES as readonly string[]).includes(path);
}

export function currentModule(path: AllowedModule): string {
  return store.get(path) || defaults[path];
}

export function currentPrompt(path: AllowedModule, fallback: string) {
  return store.get(path) || fallback;
}

function safetyIssues(path: string, content: string): string[] {
  const issues: string[] = [];
  if (!isAllowedModule(path)) issues.push("path is outside the allowed module list");
  if (path.includes("..") || path.startsWith("/") || path.includes("\\")) issues.push("path traversal blocked");
  const low = content.toLowerCase();
  for (const brand of BANNED_BRANDS) {
    if (low.includes(brand)) issues.push("banned third-party branding: " + brand);
  }
  if (SECRET_RE.test(content)) issues.push("hardcoded secret or API key blocked");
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

function isolatedCheck(path: AllowedModule, content: string): string[] {
  const issues: string[] = [];
  if (path === "modules/qlang-lib") {
    try {
      parse(content);
    } catch (e) {
      issues.push("QLang syntax check failed: " + (e instanceof Error ? e.message : String(e)));
    }
  }
  if (path.startsWith("prompts/") && content.trim().length < 40) issues.push("prompt is too short");
  return issues;
}

export function validatePatch(input: { path?: string; content?: string }) {
  const path = String(input.path || "");
  const content = String(input.content || "");
  const issues = [...safetyIssues(path, content)];
  if (isAllowedModule(path)) issues.push(...isolatedCheck(path, content));
  const ok = issues.length === 0;
  log("validate", ok, ok ? "ok" : issues.join("; "), path);
  return { ok, issues, path, bytes: content.length };
}

export function proposePatch(input: { path?: string; content?: string; reason?: string }) {
  const check = validatePatch(input);
  log("propose", check.ok, String(input.reason || check.issues.join("; ") || "proposed"), check.path);
  return { ...check, proposed: check.ok, reason: String(input.reason || "") };
}

export function applyPatch(input: { path?: string; content?: string }) {
  const check = validatePatch(input);
  if (!check.ok || !isAllowedModule(check.path)) {
    return { ok: false as const, issues: check.issues };
  }
  const path = check.path;
  const previous = currentModule(path);
  history.push({ version, module: path, content: previous, ts: Date.now() });
  version += 1;
  store.set(path, String(input.content || ""));
  maybeWriteLocal(path, String(input.content || ""));
  log("apply", true, "applied version " + version, path);
  return { ok: true as const, version, module: path, previousBytes: previous.length };
}

export function rollbackPatch() {
  const snap = history.pop();
  if (!snap) {
    log("rollback", false, "no snapshot");
    return { ok: false as const, error: "No snapshot to roll back" };
  }
  store.set(snap.module, snap.content);
  version = snap.version;
  maybeWriteLocal(snap.module, snap.content);
  log("rollback", true, "restored version " + snap.version, snap.module);
  return { ok: true as const, version: snap.version, module: snap.module };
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

function maybeWriteLocal(path: AllowedModule, content: string) {
  if (!localFsEnabled()) return;
  // Local-only escape hatch. Vercel never reaches this branch.
  void import("node:fs").then((fs) => {
    const dir = "var/self-edit";
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${dir}/${path.replace("/", "__")}.txt`, content);
  }).catch(() => null);
}

export function resetSelfEditForTest() {
  store.clear();
  for (const [k, v] of Object.entries(defaults) as [AllowedModule, string][]) store.set(k, v);
  history.length = 0;
  audit.length = 0;
  version = 1;
}
