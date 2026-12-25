import assert from "node:assert/strict";
import test from "node:test";
import { lex } from "./lexer.ts";
import { parse } from "./parser.ts";
import { runQLang, compileQLang, qlangTool } from "./index.ts";
import { compactnessBenchmark } from "./benchmark.ts";

test("lexer and parser accept compact QLang", () => {
  const tokens = lex('let x = 1 + 2\nfn add(a, b) { return a + b }');
  assert.ok(tokens.some((t) => t.value === "let"));
  const ast = parse("let x = 2\nx |> abs");
  assert.equal(ast.body.length, 2);
});

test("evaluator runs assignments, functions, conditionals, loops, and pipelines", () => {
  const out = runQLang(`
    fn add(a, b) { return a + b }
    let s = 0
    for i in 0..5 { s = add(s, i) }
    if s == 10 { s = s |> abs } else { s = 0 }
    s
  `);
  assert.equal(out.value, 10);
});

test("quantum primitives emit OpenQASM with the local-job header", () => {
  const out = runQLang(`
    qreg q[2]
    h q[0]
    x q[1]
    ry q[0], 1.570796
    cx q[0], q[1]
    measure q
  `);
  assert.match(out.qasm, /OPENQASM 2.0/);
  assert.match(out.qasm, /NOT A LIVE IBM JOB/);
  assert.match(out.qasm, /h q\[0\]/);
  assert.match(out.qasm, /cx q\[0\], q\[1\]/);
});

test("Bell circuit QASM emits each measurement once", () => {
  const out = runQLang(`
    qreg q[2]
    h q[0]
    cx q[0], q[1]
    measure q[0]
    measure q[1]
  `);
  assert.equal((out.qasm.match(/measure q\[0\] -> c\[0\];/g) || []).length, 1);
  assert.equal((out.qasm.match(/measure q\[1\] -> c\[1\];/g) || []).length, 1);
});

test("qlink_encode and qsam_encode return decode-ready packets", () => {
  const a = runQLang('qlink_encode("Q")');
  const b = runQLang('qsam_encode("0101")');
  assert.equal((a.value as { note: string }).note, "NOT A LIVE IBM JOB");
  assert.equal((b.value as { bits: number[] }).bits.join(""), "0101");
});

test("transpilers emit JavaScript, Python, and QASM", () => {
  const compiled = compileQLang("let x = 3\nx + 1");
  assert.match(compiled.js, /let x = 3/);
  assert.match(compiled.python, /x = 3/);
  assert.match(compiled.qasm, /NOT A LIVE IBM JOB/);
});

test("compactness benchmark reports a ratio and matching values", () => {
  const bench = compactnessBenchmark();
  assert.equal(bench.qlang_value, bench.js_value);
  assert.ok(bench.compactness_ratio > 1);
  const tool = qlangTool({ action: "bench" });
  assert.equal(tool.ok, true);
});
