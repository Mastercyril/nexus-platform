/** Generated from src/lib/qlang/index.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
import { lex } from "./lexer.mjs";
import { parse } from "./parser.mjs";
import { evaluate } from "./runtime.mjs";
import { transpileJs, transpilePython, transpileQasm } from "./transpile.mjs";
import { compactnessBenchmark } from "./benchmark.mjs";
export { lex, parse, evaluate, transpileJs, transpilePython, transpileQasm, compactnessBenchmark };
export function runQLang(source) {
    const ast = parse(source);
    const result = evaluate(ast);
    return { ...result, ast };
}
export function compileQLang(source) {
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
export function qlangTool(input) {
    const source = String(input?.source || "");
    const action = String(input?.action || "eval");
    if (action === "bench")
        return { ok: true, action, bench: compactnessBenchmark() };
    if (!source.trim())
        return { ok: false, error: "QLang source required" };
    try {
        if (action === "lex")
            return { ok: true, action, tokens: lex(source) };
        const compiled = compileQLang(source);
        if (action === "js")
            return { ok: true, action, code: compiled.js };
        if (action === "python")
            return { ok: true, action, code: compiled.python };
        if (action === "qasm")
            return { ok: true, action, code: compiled.qasm };
        if (action === "compile")
            return { ok: true, action, ...compiled };
        return {
            ok: true,
            action: "eval",
            value: compiled.value,
            stdout: compiled.stdout,
            qasm: compiled.qasm,
            steps: compiled.steps,
        };
    }
    catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
}
