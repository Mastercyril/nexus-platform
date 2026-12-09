/**
 * Local gate composer and statevector simulator.
 * Up to 10 qubits. Not a live IBM Quantum job.
 * Qubit 0 is the least-significant bit (Qiskit bit order).
 */

const MAX_QUBITS = 10;

function C(re, im = 0) {
  return { re, im };
}
function cadd(a, b) {
  return C(a.re + b.re, a.im + b.im);
}
function cmul(a, b) {
  return C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
}
function cscale(a, s) {
  return C(a.re * s, a.im * s);
}
function mag2(a) {
  return a.re * a.re + a.im * a.im;
}

function rx(theta) {
  const c = Math.cos(theta / 2);
  const s = Math.sin(theta / 2);
  return [
    [C(c, 0), C(0, -s)],
    [C(0, -s), C(c, 0)],
  ];
}
function ry(theta) {
  const c = Math.cos(theta / 2);
  const s = Math.sin(theta / 2);
  return [
    [C(c, 0), C(-s, 0)],
    [C(s, 0), C(c, 0)],
  ];
}
function rz(theta) {
  const c = Math.cos(theta / 2);
  const s = Math.sin(theta / 2);
  return [
    [C(c, -s), C(0, 0)],
    [C(0, 0), C(c, s)],
  ];
}

const H = 1 / Math.sqrt(2);
const MAT = {
  h: [
    [C(H, 0), C(H, 0)],
    [C(H, 0), C(-H, 0)],
  ],
  x: [
    [C(0, 0), C(1, 0)],
    [C(1, 0), C(0, 0)],
  ],
  y: [
    [C(0, 0), C(0, -1)],
    [C(0, 1), C(0, 0)],
  ],
  z: [
    [C(1, 0), C(0, 0)],
    [C(0, 0), C(-1, 0)],
  ],
  s: [
    [C(1, 0), C(0, 0)],
    [C(0, 0), C(0, 1)],
  ],
  t: [
    [C(1, 0), C(0, 0)],
    [C(0, 0), C(Math.SQRT1_2, Math.SQRT1_2)],
  ],
};

function apply1(state, q, m) {
  const bit = 1 << q;
  const next = state.map(() => C(0, 0));
  for (let i = 0; i < state.length; i++) {
    if (i & bit) continue;
    const i1 = i | bit;
    const a0 = state[i];
    const a1 = state[i1];
    next[i] = cadd(cmul(m[0][0], a0), cmul(m[0][1], a1));
    next[i1] = cadd(cmul(m[1][0], a0), cmul(m[1][1], a1));
  }
  return next;
}

function applyControlled(state, control, target, kind) {
  const cb = 1 << control;
  const tb = 1 << target;
  const next = state.map(() => C(0, 0));
  for (let i = 0; i < state.length; i++) {
    let j = i;
    if (i & cb) {
      if (kind === "cnot") j = i ^ tb;
      else if (kind === "cz" && i & tb) {
        next[i] = cscale(state[i], -1);
        continue;
      }
    }
    next[j] = cadd(next[j], state[i]);
  }
  return next;
}

function blank(n) {
  const state = Array.from({ length: 1 << n }, () => C(0, 0));
  state[0] = C(1, 0);
  return state;
}

function matrixFor(op) {
  if (op.gate === "rx") return rx(Number(op.theta) || 0);
  if (op.gate === "ry") return ry(Number(op.theta) || 0);
  if (op.gate === "rz") return rz(Number(op.theta) || 0);
  return MAT[op.gate];
}

/**
 * @param {number} n
 * @param {{gate:string,q?:number,control?:number,theta?:number}[]} ops
 */
export function simulate(n, ops) {
  const qubits = Number(n);
  if (!Number.isInteger(qubits) || qubits < 1 || qubits > MAX_QUBITS) {
    throw new Error(`Use 1 to ${MAX_QUBITS} qubits`);
  }
  let state = blank(qubits);
  const measures = [];
  for (const op of ops || []) {
    const gate = String(op.gate || "").toLowerCase();
    const q = Number(op.q);
    if (gate === "measure") {
      if (q >= 0 && q < qubits) measures.push(q);
      continue;
    }
    if (gate === "cnot" || gate === "cz") {
      const control = Number(op.control);
      const target = Number.isInteger(q) ? q : Number(op.target);
      if (![control, target].every((i) => Number.isInteger(i) && i >= 0 && i < qubits) || control === target) {
        throw new Error(`${gate.toUpperCase()} needs two different qubits`);
      }
      state = applyControlled(state, control, target, gate);
      continue;
    }
    const m = matrixFor({ gate, theta: op.theta });
    if (!m) throw new Error(`Unknown gate ${gate}`);
    if (!Number.isInteger(q) || q < 0 || q >= qubits) throw new Error(`${gate} needs a qubit`);
    state = apply1(state, q, m);
  }
  const probs = state.map((a) => mag2(a));
  const norm = probs.reduce((s, p) => s + p, 0) || 1;
  const p = probs.map((x) => x / norm);
  return { n: qubits, state, probabilities: p, measures };
}

export function bitstring(n, index) {
  return index.toString(2).padStart(n, "0");
}

/** Ideal shot counts from probabilities. Top bars are enough for the histogram. */
export function histogram(probabilities, shots = 1024) {
  const n = Math.round(Math.log2(probabilities.length));
  const rows = probabilities.map((p, i) => ({
    bit: bitstring(n, i),
    p,
    count: Math.round(p * shots),
  }));
  let drift = shots - rows.reduce((s, r) => s + r.count, 0);
  if (rows.length && drift) {
    let idx = 0;
    for (let i = 1; i < rows.length; i++) if (rows[i].p > rows[idx].p) idx = i;
    rows[idx].count += drift;
  }
  return rows.filter((r) => r.count > 0 || r.p > 1e-8).sort((a, b) => b.count - a.count);
}

function shannon(probabilities) {
  let h = 0;
  for (const p of probabilities) {
    if (p > 1e-15) h -= p * Math.log2(p);
  }
  const max = Math.log2(probabilities.length) || 1;
  return Math.max(0, Math.min(1, h / max));
}

/**
 * SCORE / QSAM / ESCORT on the local distribution.
 * R = 0.35 QAS + 0.20 ρ_E + 0.20 prior + 0.15(1−H) + 0.10 job
 * Not a live IBM job.
 */
export function scorePath(probabilities) {
  const H = shannon(probabilities);
  const rhoE = probabilities.reduce((s, p) => s + p * p, 0);
  const qas = Math.max(0, Math.min(1, 1 - H));
  const prior = 0.5;
  const job = 1;
  const R = 0.35 * qas + 0.2 * rhoE + 0.2 * prior + 0.15 * (1 - H) + 0.1 * job;
  const score = Math.max(0, Math.min(1, R));
  const escort = score >= 0.72 ? "PASS" : score >= 0.5 ? "HOLD" : "FAIL";
  let top = 0;
  for (let i = 1; i < probabilities.length; i++) if (probabilities[i] > probabilities[top]) top = i;
  const n = Math.round(Math.log2(probabilities.length));
  const bits = bitstring(n, top);
  let fp = 0;
  for (let i = 0; i < bits.length; i++) {
    const b = bits[i] === "1" ? 1 : 0;
    const w = (i + 1) / bits.length;
    const g = 1 / (w * w + 0.1);
    const theta = b * (Math.PI / 2) + g * (Math.PI / 8);
    fp = (fp + Math.round(theta * 1e6) * (i + 3)) % 0xffffffff;
  }
  const qsam = (fp >>> 0).toString(16).padStart(8, "0");
  return {
    H: +H.toFixed(4),
    rhoE: +rhoE.toFixed(4),
    qas: +qas.toFixed(4),
    prior,
    job,
    score: +score.toFixed(4),
    escort,
    qsam,
    top: bits,
    formula: "R = 0.35 QAS + 0.20 ρ_E + 0.20 prior + 0.15(1−H) + 0.10 job",
    note: "Local SCORE / QSAM / ESCORT. Not a live IBM job.",
  };
}

function fmt(n) {
  const x = Math.abs(n) < 1e-8 ? 0 : n;
  return String(+x.toFixed(6));
}

export function toOpenQASM(n, ops) {
  const lines = [
    "OPENQASM 2.0;",
    'include "qelib1.inc";',
    "// NOT A LIVE IBM JOB — NEXUS local composer",
    `qreg q[${n}];`,
    `creg c[${n}];`,
  ];
  let measured = false;
  for (const op of ops || []) {
    const gate = String(op.gate || "").toLowerCase();
    const q = Number(op.q);
    if (gate === "measure") {
      lines.push(`measure q[${q}] -> c[${q}];`);
      measured = true;
      continue;
    }
    if (gate === "cnot") {
      lines.push(`cx q[${Number(op.control)}],q[${q}];`);
      continue;
    }
    if (gate === "cz") {
      lines.push(`cz q[${Number(op.control)}],q[${q}];`);
      continue;
    }
    if (gate === "rx" || gate === "ry" || gate === "rz") {
      lines.push(`${gate}(${fmt(Number(op.theta) || 0)}) q[${q}];`);
      continue;
    }
    lines.push(`${gate} q[${q}];`);
  }
  if (!measured) lines.push("measure q -> c;");
  return lines.join("\n");
}

export function toQiskit(n, ops) {
  const lines = [
    "from qiskit import QuantumCircuit",
    `qc = QuantumCircuit(${n}, ${n})`,
    "# NOT A LIVE IBM JOB — local export",
  ];
  let measured = false;
  for (const op of ops || []) {
    const gate = String(op.gate || "").toLowerCase();
    const q = Number(op.q);
    if (gate === "measure") {
      lines.push(`qc.measure(${q}, ${q})`);
      measured = true;
      continue;
    }
    if (gate === "cnot") {
      lines.push(`qc.cx(${Number(op.control)}, ${q})`);
      continue;
    }
    if (gate === "cz") {
      lines.push(`qc.cz(${Number(op.control)}, ${q})`);
      continue;
    }
    if (gate === "rx" || gate === "ry" || gate === "rz") {
      lines.push(`qc.${gate}(${fmt(Number(op.theta) || 0)}, ${q})`);
      continue;
    }
    lines.push(`qc.${gate}(${q})`);
  }
  if (!measured) lines.push(`qc.measure(range(${n}), range(${n}))`);
  lines.push("print(qc)");
  return lines.join("\n");
}

export { MAX_QUBITS };
