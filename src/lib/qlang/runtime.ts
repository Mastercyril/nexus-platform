import { QLangError } from "./lexer.ts";
import type { Expr, Program, Stmt } from "./parser.ts";

const MAX_STEPS = 20000;
const MAX_DEPTH = 64;
const PI = Math.PI;
const DEFAULT_GF = 1.058;

export type QubitRef = { reg: string; index: number };
export type CircuitOp =
  | { op: "h" | "x"; q: QubitRef }
  | { op: "ry"; q: QubitRef; theta: number }
  | { op: "cx"; c: QubitRef; t: QubitRef }
  | { op: "measure"; reg: string; index?: number };

export type Circuit = {
  regs: Record<string, number>;
  ops: CircuitOp[];
};

export type EvalResult = {
  value: unknown;
  stdout: string[];
  circuit: Circuit;
  qasm: string;
  steps: number;
};

type FnVal = { kind: "fn"; name: string; params: string[]; body: Stmt[]; env: Env };
type QRefVal = { kind: "qref"; reg: string; index: number };
type QRegVal = { kind: "qreg"; name: string; size: number };

class Env {
  values = new Map<string, unknown>();
  parent?: Env;
  constructor(parent?: Env) {
    this.parent = parent;
  }
  get(name: string): unknown {
    if (this.values.has(name)) return this.values.get(name);
    if (this.parent) return this.parent.get(name);
    throw new QLangError(`Unknown name '${name}'`);
  }
  set(name: string, value: unknown) {
    this.values.set(name, value);
  }
  assign(name: string, value: unknown) {
    if (this.values.has(name) || !this.parent) {
      this.values.set(name, value);
      return;
    }
    this.parent.assign(name, value);
  }
}

function truthy(v: unknown) {
  return !(v === false || v === 0 || v === "" || v == null);
}

function asNumber(v: unknown, label: string) {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new QLangError(`${label} must be a number`);
  return n;
}

function hashBits(str: string): number[] {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bits: number[] = [];
  let x = h >>> 0;
  for (let i = 0; i < 16; i++) {
    bits.push((x >> (i % 32)) & 1);
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
  }
  return bits;
}

function qsamG(i: number, n: number) {
  const w = (i + 1) / Math.max(n, 1);
  return 1 / (w * w + 0.1);
}

function bitsOf(input: unknown): number[] {
  if (Array.isArray(input)) return input.map((b) => (Number(b) ? 1 : 0));
  const s = String(input ?? "");
  if (/^[01]+$/.test(s)) return s.split("").map(Number);
  return hashBits(s);
}

function encodePacket(input: unknown, mode: "codex" | "qsam") {
  const bits = bitsOf(input);
  const n = bits.length || 1;
  const thetas = bits.map((b, i) => b * (PI / 2) + (mode === "qsam" ? qsamG(i, n) : DEFAULT_GF) * (PI / 8));
  return {
    bits,
    thetas,
    p1: thetas.map((t) => Math.sin(t / 2) ** 2),
    mode,
    note: "NOT A LIVE IBM JOB",
  };
}

export function circuitToQasm(circuit: Circuit): string {
  const lines = ["OPENQASM 2.0;", 'include "qelib1.inc";', "// NOT A LIVE IBM JOB"];
  const regs = Object.entries(circuit.regs);
  if (!regs.length) lines.push("qreg q[1];", "creg c[1];");
  for (const [name, size] of regs) {
    lines.push(`qreg ${name}[${size}];`);
    lines.push(`creg ${name === "q" ? "c" : `c_${name}`}[${size}];`);
  }
  const measured = new Set<string>();
  for (const op of circuit.ops) {
    if (op.op === "h" || op.op === "x") lines.push(`${op.op} ${op.q.reg}[${op.q.index}];`);
    else if (op.op === "ry") lines.push(`ry(${op.theta.toFixed(8)}) ${op.q.reg}[${op.q.index}];`);
    else if (op.op === "cx") lines.push(`cx ${op.c.reg}[${op.c.index}], ${op.t.reg}[${op.t.index}];`);
    else if (op.op === "measure") {
      const size = circuit.regs[op.reg] || 1;
      const indices = op.index == null ? Array.from({ length: size }, (_, i) => i) : [op.index];
      const creg = op.reg === "q" ? "c" : `c_${op.reg}`;
      for (const i of indices) {
        const key = `${op.reg}[${i}]`;
        if (measured.has(key)) continue;
        measured.add(key);
        lines.push(`measure ${op.reg}[${i}] -> ${creg}[${i}];`);
      }
    }
  }
  return lines.join("\n");
}

class Runtime {
  steps = 0;
  depth = 0;
  stdout: string[] = [];
  circuit: Circuit = { regs: {}, ops: [] };

  tick() {
    this.steps += 1;
    if (this.steps > MAX_STEPS) throw new QLangError("QLang step limit exceeded");
  }

  qubit(value: unknown): QubitRef {
    if (value && typeof value === "object" && (value as QRefVal).kind === "qref") {
      return { reg: (value as QRefVal).reg, index: (value as QRefVal).index };
    }
    throw new QLangError("Expected a qubit reference like q[0]");
  }

  evalExpr(expr: Expr, env: Env): unknown {
    this.tick();
    switch (expr.kind) {
      case "literal":
        return expr.value;
      case "ident": {
        if (expr.name === "pi") return PI;
        if (this.circuit.regs[expr.name] != null) {
          return { kind: "qreg", name: expr.name, size: this.circuit.regs[expr.name] } satisfies QRegVal;
        }
        return env.get(expr.name);
      }
      case "unary": {
        const v = this.evalExpr(expr.expr, env);
        if (expr.op === "-") return -asNumber(v, "operand");
        return !truthy(v);
      }
      case "binary": {
        if (expr.op === "and") return truthy(this.evalExpr(expr.left, env)) && truthy(this.evalExpr(expr.right, env));
        if (expr.op === "or") return truthy(this.evalExpr(expr.left, env)) || truthy(this.evalExpr(expr.right, env));
        const l = this.evalExpr(expr.left, env);
        const r = this.evalExpr(expr.right, env);
        switch (expr.op) {
          case "+":
            return typeof l === "string" || typeof r === "string" ? String(l) + String(r) : asNumber(l, "left") + asNumber(r, "right");
          case "-":
            return asNumber(l, "left") - asNumber(r, "right");
          case "*":
            return asNumber(l, "left") * asNumber(r, "right");
          case "/":
            return asNumber(l, "left") / asNumber(r, "right");
          case "%":
            return asNumber(l, "left") % asNumber(r, "right");
          case "==":
            return l === r;
          case "!=":
            return l !== r;
          case "<":
            return asNumber(l, "left") < asNumber(r, "right");
          case ">":
            return asNumber(l, "left") > asNumber(r, "right");
          case "<=":
            return asNumber(l, "left") <= asNumber(r, "right");
          case ">=":
            return asNumber(l, "left") >= asNumber(r, "right");
          default:
            throw new QLangError("Unknown operator " + expr.op);
        }
      }
      case "array":
        return expr.items.map((item) => this.evalExpr(item, env));
      case "index": {
        const target = this.evalExpr(expr.target, env);
        const index = asNumber(this.evalExpr(expr.index, env), "index");
        if (target && typeof target === "object" && (target as QRegVal).kind === "qreg") {
          const reg = target as QRegVal;
          if (index < 0 || index >= reg.size) throw new QLangError("Qubit index out of range");
          return { kind: "qref", reg: reg.name, index } satisfies QRefVal;
        }
        if (Array.isArray(target)) return target[index];
        if (typeof target === "string") return target[index];
        throw new QLangError("Cannot index that value");
      }
      case "pipeline": {
        const left = this.evalExpr(expr.left, env);
        if (expr.right.kind === "call") {
          const callee = this.evalExpr(expr.right.callee, env);
          const args = [left, ...expr.right.args.map((a) => this.evalExpr(a, env))];
          return this.invoke(callee, args);
        }
        const right = this.evalExpr(expr.right, env);
        return this.invoke(right, [left]);
      }
      case "call": {
        const callee = this.evalExpr(expr.callee, env);
        const args = expr.args.map((a) => this.evalExpr(a, env));
        return this.invoke(callee, args);
      }
    }
  }

  invoke(callee: unknown, args: unknown[]): unknown {
    this.tick();
    if (typeof callee === "function") return (callee as (...a: unknown[]) => unknown)(...args);
    if (callee && typeof callee === "object" && (callee as FnVal).kind === "fn") {
      const fn = callee as FnVal;
      if (this.depth >= MAX_DEPTH) throw new QLangError("QLang recursion limit exceeded");
      this.depth += 1;
      const local = new Env(fn.env);
      fn.params.forEach((p, i) => local.set(p, args[i]));
      try {
        const result = this.execBlock(fn.body, local);
        return result.returned ? result.value : result.value;
      } finally {
        this.depth -= 1;
      }
    }
    throw new QLangError("Value is not callable");
  }

  execStmt(stmt: Stmt, env: Env): { returned: boolean; value: unknown } {
    this.tick();
    switch (stmt.kind) {
      case "let":
        env.set(stmt.name, this.evalExpr(stmt.expr, env));
        return { returned: false, value: undefined };
      case "assign":
        env.assign(stmt.name, this.evalExpr(stmt.expr, env));
        return { returned: false, value: undefined };
      case "fn":
        env.set(stmt.name, { kind: "fn", name: stmt.name, params: stmt.params, body: stmt.body, env } satisfies FnVal);
        return { returned: false, value: undefined };
      case "if":
        if (truthy(this.evalExpr(stmt.test, env))) return this.execBlock(stmt.then, new Env(env));
        if (stmt.else) return this.execBlock(stmt.else, new Env(env));
        return { returned: false, value: undefined };
      case "while": {
        let last: unknown;
        let guard = 0;
        while (truthy(this.evalExpr(stmt.test, env))) {
          guard += 1;
          if (guard > MAX_STEPS) throw new QLangError("QLang loop limit exceeded");
          const out = this.execBlock(stmt.body, new Env(env));
          if (out.returned) return out;
          last = out.value;
        }
        return { returned: false, value: last };
      }
      case "for": {
        const start = asNumber(this.evalExpr(stmt.start, env), "for start");
        const end = asNumber(this.evalExpr(stmt.end, env), "for end");
        let last: unknown;
        const step = start <= end ? 1 : -1;
        for (let i = start; step > 0 ? i < end : i > end; i += step) {
          const local = new Env(env);
          local.set(stmt.name, i);
          const out = this.execBlock(stmt.body, local);
          if (out.returned) return out;
          last = out.value;
        }
        return { returned: false, value: last };
      }
      case "return":
        return { returned: true, value: stmt.expr ? this.evalExpr(stmt.expr, env) : undefined };
      case "expr":
        return { returned: false, value: this.evalExpr(stmt.expr, env) };
      case "qreg":
        if (stmt.size < 1 || stmt.size > 16) throw new QLangError("qreg size must be 1..16");
        this.circuit.regs[stmt.name] = stmt.size;
        env.set(stmt.name, { kind: "qreg", name: stmt.name, size: stmt.size } satisfies QRegVal);
        return { returned: false, value: undefined };
      case "gate": {
        const args = stmt.args.map((a) => this.evalExpr(a, env));
        if (stmt.name === "h" || stmt.name === "x") {
          this.circuit.ops.push({ op: stmt.name, q: this.qubit(args[0]) });
        } else if (stmt.name === "ry") {
          this.circuit.ops.push({ op: "ry", q: this.qubit(args[0]), theta: asNumber(args[1], "ry theta") });
        } else {
          this.circuit.ops.push({ op: "cx", c: this.qubit(args[0]), t: this.qubit(args[1]) });
        }
        return { returned: false, value: undefined };
      }
      case "measure": {
        const target = this.evalExpr(stmt.target, env);
        if (target && typeof target === "object" && (target as QRefVal).kind === "qref") {
          const qref = target as QRefVal;
          this.circuit.ops.push({ op: "measure", reg: qref.reg, index: qref.index });
        } else {
          const reg =
            target && typeof target === "object" && (target as QRegVal).kind === "qreg"
              ? (target as QRegVal).name
              : String(target);
          this.circuit.ops.push({ op: "measure", reg });
        }
        return { returned: false, value: undefined };
      }
    }
  }

  execBlock(body: Stmt[], env: Env) {
    let value: unknown;
    for (const stmt of body) {
      const out = this.execStmt(stmt, env);
      value = out.value;
      if (out.returned) return out;
    }
    return { returned: false, value };
  }
}

function builtins(rt: Runtime): Env {
  const env = new Env();
  env.set("print", (...args: unknown[]) => {
    rt.stdout.push(args.map(String).join(" "));
    return args[0];
  });
  env.set("len", (v: unknown) => (Array.isArray(v) || typeof v === "string" ? v.length : 0));
  env.set("abs", (v: unknown) => Math.abs(asNumber(v, "abs")));
  env.set("sin", (v: unknown) => Math.sin(asNumber(v, "sin")));
  env.set("cos", (v: unknown) => Math.cos(asNumber(v, "cos")));
  env.set("sqrt", (v: unknown) => Math.sqrt(asNumber(v, "sqrt")));
  env.set("floor", (v: unknown) => Math.floor(asNumber(v, "floor")));
  env.set("range", (n: unknown) => Array.from({ length: Math.max(0, Math.min(1024, asNumber(n, "range"))) }, (_, i) => i));
  env.set("sum", (v: unknown) => (Array.isArray(v) ? v.reduce((a, b) => a + asNumber(b, "sum"), 0) : 0));
  env.set("qlink_encode", (v: unknown) => encodePacket(v, "codex"));
  env.set("qsam_encode", (v: unknown) => encodePacket(v, "qsam"));
  return env;
}

export function evaluate(program: Program): EvalResult {
  const rt = new Runtime();
  const env = builtins(rt);
  const out = rt.execBlock(program.body, env);
  return {
    value: out.value,
    stdout: rt.stdout,
    circuit: rt.circuit,
    qasm: circuitToQasm(rt.circuit),
    steps: rt.steps,
  };
}
