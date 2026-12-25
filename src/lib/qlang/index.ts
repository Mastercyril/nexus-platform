import { lex } from "./lexer.ts";
import { parse, type Program } from "./parser.ts";
import { evaluate, type EvalResult } from "./runtime.ts";
import { transpileJs, transpilePython, transpileQasm } from "./transpile.ts";
import { compactnessBenchmark } from "./benchmark.ts";

export { lex, parse, evaluate, transpileJs, transpilePython, transpileQasm, compactnessBenchmark };
export type { Program, EvalResult };

export function runQLang(source: string): EvalResult & { ast: Program } {
  const ast = parse(source);
  const result = evaluate(ast);
  return { ...result, ast };
}

export function compileQLang(source: string) {
  const ast = parse(source);
  const evaluated = evaluate(ast);
  return {
    ast,
    js: transpileJs(ast),
    python: transpilePython(ast),
    qasm: transpileQasm(ast, evaluated.qasm),
    value: evaluated.value,
    stdout: evaluated.stdout,
    steps: evaluated.steps,
  };
}

export function qlangTool(input: { source?: string; action?: string }) {
  const source = String(input?.source || "");
  const action = String(input?.action || "eval");
  if (action === "bench") return { ok: true as const, action, bench: compactnessBenchmark() };
  if (!source.trim()) return { ok: false as const, error: "QLang source required" };
  try {
    if (action === "lex") return { ok: true as const, action, tokens: lex(source) };
    const compiled = compileQLang(source);
    if (action === "js") return { ok: true as const, action, code: compiled.js };
    if (action === "python") return { ok: true as const, action, code: compiled.python };
    if (action === "qasm") return { ok: true as const, action, code: compiled.qasm };
    if (action === "compile") return { ok: true as const, action, ...compiled };
    return {
      ok: true as const,
      action: "eval",
      value: compiled.value,
      stdout: compiled.stdout,
      qasm: compiled.qasm,
      steps: compiled.steps,
    };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}
