#!/usr/bin/env node
/**
 * Emit Node-runnable copies of QLang, self-edit, and prompt defaults into api/_lib.
 * Vercel serverless functions cannot import raw TypeScript from src/.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const FILES = [
  ["src/lib/qlang/lexer.ts", "api/_lib/qlang/lexer.mjs"],
  ["src/lib/qlang/parser.ts", "api/_lib/qlang/parser.mjs"],
  ["src/lib/qlang/runtime.ts", "api/_lib/qlang/runtime.mjs"],
  ["src/lib/qlang/transpile.ts", "api/_lib/qlang/transpile.mjs"],
  ["src/lib/qlang/benchmark.ts", "api/_lib/qlang/benchmark.mjs"],
  ["src/lib/qlang/index.ts", "api/_lib/qlang/index.mjs"],
  ["src/lib/reply-style.ts", "api/_lib/reply-style.mjs"],
  ["src/lib/prompts.ts", "api/_lib/prompt-defaults.mjs"],
  ["src/lib/self-edit/engine.ts", "api/_lib/self-edit.mjs"],
  ["src/lib/nexus-identity.ts", "api/_lib/nexus-identity.mjs"],
  ["src/lib/qlink/models.ts", "api/_lib/qlink/models.mjs"],
  ["src/lib/qlink/sanitize.ts", "api/_lib/qlink/sanitize.mjs"],
  ["src/lib/qlink/synthesize.ts", "api/_lib/qlink/synthesize.mjs"],
  ["src/lib/qlink/trigger.ts", "api/_lib/qlink/trigger.mjs"],
  ["src/lib/qlink/specialists.ts", "api/_lib/qlink/specialists.mjs"],
  ["src/lib/qlink/envelope.ts", "api/_lib/qlink/envelope.mjs"],
  ["src/lib/qlink/bridge.server.ts", "api/_lib/qlink/bridge.server.mjs"],
  ["src/lib/qlink/scientist.server.ts", "api/_lib/qlink/scientist.server.mjs"],
  ["src/lib/qlink/tts.server.ts", "api/_lib/qlink/tts.server.mjs"],
];

function rewriteImports(code) {
  return code
    .replace(/from\s+["'](\.[^"']+)\.ts["']/g, 'from "$1.mjs"')
    .replace(/from\s+["']\.\.\/qlang\/parser\.mjs["']/g, 'from "./qlang/parser.mjs"')
    .replace(/from\s+["']\.\.\/prompts\.mjs["']/g, 'from "./prompt-defaults.mjs"')
    .replace(/from\s+["']\.\.\/reply-style\.mjs["']/g, 'from "./reply-style.mjs"')
    .replace(/from\s+["']\.\/reply-style\.mjs["']/g, 'from "./reply-style.mjs"')
    .replace(/from\s+["']\.\.\/private-store\.mjs["']/g, 'from "../private-store.mjs"')
    .replace(/from\s+["']\.\.\/nexus-identity\.mjs["']/g, 'from "../nexus-identity.mjs"');
}

for (const [srcRel, destRel] of FILES) {
  const src = readFileSync(join(ROOT, srcRel), "utf8");
  const out = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      importsNotUsedAsValues: ts.ImportsNotUsedAsValues.Remove,
    },
    fileName: srcRel,
  });
  const dest = join(ROOT, destRel);
  mkdirSync(dirname(dest), { recursive: true });
  const banner = `/** Generated from ${srcRel} by scripts/emit-api-runtime.mjs. Do not edit by hand. */\n`;
  writeFileSync(dest, banner + rewriteImports(out.outputText));
  console.log("wrote", destRel);
}
