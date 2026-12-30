// One or two equal-radix logical registers. Register 0 is least significant.
// Complex pairs are [real, imaginary]. This module never submits an IBM job.
const tau = 2 * Math.PI;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const gray = (i) => i ^ (i >> 1);
const add = ([a, b], [c, d]) => [a + c, b + d];
const mul = ([a, b], [c, d]) => [a * c - b * d, a * d + b * c];
const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
const norm = (z) => Math.hypot(...z);
const arg = (z) => Math.atan2(z[1], z[0]);
function check(ok, msg) {
  if (!ok) throw new RangeError(msg);
}
function register(d, n) {
  check(Number.isInteger(d) && d >= 3 && d <= 9, "d must be an integer from 3 to 9");
  check(n === 1 || n === 2, "registers must be 1 or 2");
  const k = Math.ceil(Math.log2(d)),
    width = k * n;
  const levels = range(d ** n).map((i) => [i % d, Math.floor(i / d)].slice(0, n));
  const codes = levels.map((xs) => xs.reduce((acc, x, r) => acc | (gray(x) << (r * k)), 0));
  return { d, n, k, width, levels, codes };
}

export function decodeCounts({ d, registers = 1, counts }) {
  const { width, codes, levels } = register(d, registers);
  check(counts && typeof counts === "object" && !Array.isArray(counts), "counts object required");
  let shots = 0,
    leaked = 0;
  const decoded = levels.map(() => 0);
  for (const [key, value] of Object.entries(counts)) {
    check(key.length === width && /^[01]+$/.test(key), "expected exact-width binary count keys");
    check(
      Number.isSafeInteger(value) && value >= 0 && Number.isSafeInteger(shots + value),
      "invalid shots",
    );
    const i = codes.indexOf(parseInt(key, 2));
    shots += value;
    if (i === -1) leaked += value;
    else decoded[i] += value;
  }
  check(shots > 0, "empty counts");
  return {
    shots,
    leaked,
    leakage: leaked / shots,
    accepted: shots - leaked,
    outcomes: levels.map((state, i) => ({
      state,
      count: decoded[i],
      raw: decoded[i] / shots,
      conditional: shots === leaked ? null : decoded[i] / (shots - leaked),
    })),
  };
}

// R = [[cos(t/2), -exp(-ip)sin(t/2)], [exp(ip)sin(t/2), cos(t/2)]]
function rotate(a, b, t, p) {
  const c = [Math.cos(t / 2), 0],
    s = Math.sin(t / 2);
  return [add(mul(c, a), mul(polar(-s, -p), b)), add(mul(polar(s, p), a), mul(c, b))];
}

// Unitary QR: eliminate subdiagonal entries with Givens rotations. Reconstruct
// F by applying the diagonal phases, then the adjoints in reverse order.
function fourier(d) {
  const m = range(d).map((i) => range(d).map((j) => polar(1 / Math.sqrt(d), (tau * i * j) / d)));
  const undo = [];
  for (let col = 0; col < d - 1; col++)
    for (let b = d - 1; b > col; b--) {
      const a = b - 1,
        x = m[a][col],
        y = m[b][col];
      if (norm(y) < 1e-13) continue;
      const t = 2 * Math.atan2(norm(y), norm(x)),
        p = arg(y) - arg(x);
      for (let j = 0; j < d; j++) [m[a][j], m[b][j]] = rotate(m[a][j], m[b][j], -t, p);
      undo.push({ op: "R", a, b, theta: t, phi: p });
    }
  return [...range(d).map((a) => ({ op: "P", a, angle: arg(m[a][a]) })), ...undo.reverse()];
}

function emitter(reg) {
  const lines = [],
    { width, k, codes } = reg;
  const q = (i) => "q[" + i + "]";
  function emit(line) {
    check(lines.length < 12000, "export exceeds 12,000 instructions; split the circuit");
    lines.push(line + ";");
  }
  // Complement zero controls around a fully specified controlled operation.
  function gate(indices, word, target, op, flip = false) {
    const controls = indices.filter((i) => i !== target);
    const mask = controls.filter((i) => !(word & (1 << i)));
    if (flip) mask.push(target);
    for (const i of mask) emit("x " + q(i));
    const prefix = controls.length ? "ctrl(" + controls.length + ") @ " : "";
    emit(prefix + op + " " + [...controls, target].map(q).join(", "));
    for (const i of mask.reverse()) emit("x " + q(i));
  }
  function pair(indices, from, to, op) {
    // Conjugate by swaps along a Gray path and undo every temporary swap.
    const path = [];
    let a = from;
    for (const i of indices) {
      if (((a ^ to) & (1 << i)) === 0) continue;
      if ((a ^ to) === 1 << i) {
        gate(indices, a, i, op, Boolean(a & (1 << i)));
        break;
      }
      gate(indices, a, i, "x");
      path.push([a, i]);
      a ^= 1 << i;
    }
    for (const [v, i] of path.reverse()) gate(indices, v, i, "x");
  }
  function shift(target, by, control = null) {
    const indices = control === null ? range(k).map((i) => i + k * target) : range(width);
    const code = (j) =>
      (gray(j) << (k * target)) | (control === null ? 0 : gray(control) << (k * (1 - target)));
    const seen = new Set();
    for (let j = 0; j < reg.d; j++) {
      if (seen.has(j)) continue;
      seen.add(j);
      for (let v = (j + by) % reg.d; v !== j; v = (v + by) % reg.d) {
        seen.add(v);
        pair(indices, code(j), code(v), "x");
      }
    }
  }
  return {
    prepare(i) {
      for (const bit of range(width)) if (codes[i] & (1 << bit)) emit("x " + q(bit));
    },
    apply(g, target) {
      const indices = range(k).map((i) => i + target * k);
      const code = (j) => gray(j) << (target * k);
      const phase = (j, t) => {
        if (Math.abs(t) > 1e-13)
          gate(indices, code(j), target * k, "p(" + t + ")", !(code(j) & (1 << (target * k))));
      };
      if (g.op === "X") shift(target, 1);
      if (g.op === "SUM") for (let j = 1; j < reg.d; j++) shift(target, j, j);
      if (g.op === "Z") for (let j = 1; j < reg.d; j++) phase(j, (tau * j) / reg.d);
      if (g.op === "P") phase(g.a, g.angle);
      if (g.op === "R")
        pair(indices, code(g.a), code(g.b), "U(" + [g.theta, g.phi, -g.phi].join(", ") + ")");
      if (g.op === "F") for (const step of fourier(reg.d)) this.apply(step, target);
    },
    result() {
      return {
        instructionCount: lines.length,
        qasm: [
          "OPENQASM 3.0;",
          'include "stdgates.inc";',
          "// Logical simulation export. No hardware execution.",
          "qubit[" + width + "] q;",
          "bit[" + width + "] c;",
          ...lines,
          "c = measure q;",
        ].join("\n"),
      };
    },
  };
}

export function runQudit({ d, registers = 1, initial, gates = [], counts } = {}) {
  const reg = register(d, registers);
  const { levels, codes, width } = reg;
  const valid = (v) => Number.isInteger(v) && v >= 0 && v < d;
  const start = initial === undefined ? range(registers).fill(0) : initial;
  check(
    Array.isArray(start) && start.length === registers && start.every(valid),
    "invalid initial levels",
  );
  check(Array.isArray(gates) && gates.length <= 64, "provide up to 64 gates");
  const index = start[0] + d * (start[1] || 0);
  const writer = emitter(reg);
  writer.prepare(index);
  const state = levels.map((_, i) => [Number(i === index), 0]);
  for (const g of gates) {
    check(g && ["X", "Z", "F", "R", "SUM"].includes(g.op), "unknown gate");
    const target = g.target === undefined ? (g.op === "SUM" ? 1 : 0) : g.target;
    check(target === 0 || (target === 1 && registers === 2), "invalid target");
    if (g.op === "SUM") check(registers === 2, "SUM needs two registers");
    if (g.op === "R") {
      check(valid(g.a) && valid(g.b) && g.a !== g.b, "invalid rotation levels");
      check(
        [g.theta, g.phi].every((x) => Number.isFinite(x) && Math.abs(x) <= 1e6),
        "invalid radians",
      );
    }
    // The simulator applies the DFT and shift directly, not the emitted gates.
    for (let other = 0; other < d ** (registers - 1); other++) {
      const idx = (j) => (target === 0 ? j + d * other : other + d * j);
      const v = range(d).map((j) => state[idx(j)]);
      if (g.op === "R") [state[idx(g.a)], state[idx(g.b)]] = rotate(v[g.a], v[g.b], g.theta, g.phi);
      for (let j = 0; j < d; j++) {
        if (g.op === "Z") state[idx(j)] = mul(v[j], polar(1, (tau * j) / d));
        if (g.op === "X" || g.op === "SUM") state[idx((j + (g.op === "X" ? 1 : other)) % d)] = v[j];
        if (g.op === "F")
          state[idx(j)] = v.reduce(
            (z, x, l) => add(z, mul(x, polar(1 / Math.sqrt(d), (tau * j * l) / d))),
            [0, 0],
          );
      }
    }
    writer.apply(g, target);
  }
  const outcomes = levels.map((level, i) => ({
    level,
    bits: codes[i].toString(2).padStart(width, "0"),
    amplitude: state[i],
    probability: norm(state[i]) ** 2,
  }));
  return {
    kind: "classical_simulation",
    submitted: false,
    d,
    registers,
    qubits: width,
    unused: 2 ** width - levels.length,
    outcomes,
    ...writer.result(),
    ...(counts !== undefined ? { observed: decodeCounts({ d, registers, counts }) } : {}),
  };
}
