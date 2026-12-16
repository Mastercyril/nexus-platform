/**
 * Circuit file loader and a local Quantum Supremacy benchmark.
 * Random circuit sampling, Linear XEB, and Porter-Thomas stats.
 * Everything here is a classical statevector. It is not an IBM Quantum hardware job.
 */

import { scorePath, simulate } from "./composer.js";

const MAX_QUBITS = 10;
const SUPREMACY_QUBITS = 8;

function mulberry32(seed) {
  let a = (Number(seed) || 1) >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gridCols(n) {
  return Math.max(1, Math.ceil(Math.sqrt(n)));
}

/** Even or odd bonds on a 2D grid. orientation is "h" or "v". */
export function gridBonds(n, orientation, parity) {
  const cols = gridCols(n);
  const bonds = [];
  if (orientation === "h") {
    for (let q = 0; q < n; q++) {
      const col = q % cols;
      const row = Math.floor(q / cols);
      if (col % 2 !== parity || col + 1 >= cols) continue;
      const partner = q + 1;
      if (partner < n && Math.floor(partner / cols) === row) bonds.push([q, partner]);
    }
    return bonds;
  }
  for (let q = 0; q < n; q++) {
    const row = Math.floor(q / cols);
    if (row % 2 !== parity) continue;
    const partner = q + cols;
    if (partner < n) bonds.push([q, partner]);
  }
  return bonds;
}

/**
 * Random circuit sampling on a 2D grid.
 * Each layer is single-qubit gates, then an entangling CZ pattern.
 * @param {number} n
 * @param {number} depth
 * @param {number} seed
 */
export function randomCircuit(n, depth, seed = 1) {
  const qubits = Math.max(2, Math.min(SUPREMACY_QUBITS, Math.round(Number(n) || 2)));
  const layers = Math.max(1, Math.min(12, Math.round(Number(depth) || 1)));
  const rng = mulberry32(seed);
  const singles = ["h", "x", "y", "s", "t"];
  const axes = ["rx", "ry", "rz"];
  const ops = [];
  for (let layer = 0; layer < layers; layer++) {
    for (let q = 0; q < qubits; q++) {
      if (rng() < 0.55) {
        ops.push({ gate: singles[Math.floor(rng() * singles.length)], q });
      } else {
        ops.push({
          gate: axes[Math.floor(rng() * axes.length)],
          q,
          theta: (rng() * 2 - 1) * Math.PI,
        });
      }
    }
    const orientation = layer % 2 === 0 ? "h" : "v";
    const parity = Math.floor(layer / 2) % 2;
    for (const [control, target] of gridBonds(qubits, orientation, parity)) {
      ops.push({ gate: "cz", control, q: target });
    }
  }
  return ops;
}

/** Depolarizing mixture. epsilon 0 keeps the ideal distribution. */
export function mixNoise(probabilities, epsilon) {
  const e = Math.max(0, Math.min(1, Number(epsilon) || 0));
  const n = probabilities.length || 1;
  return probabilities.map((p) => (1 - e) * p + e / n);
}

/** Linear cross-entropy benchmarking fidelity. Ideal versus itself is purity − 1. */
export function linearXeb(ideal, sample) {
  const n = Math.min(ideal.length, sample.length);
  let acc = 0;
  for (let i = 0; i < n; i++) acc += ideal[i] * sample[i];
  return n * acc - 1;
}

/**
 * Porter-Thomas diagnostics on an ideal distribution.
 * mean of N·p is 1 for any normalized distribution.
 * purity N·Σp² is 2 for a Porter-Thomas speckle and 1 for the uniform distribution.
 */
export function porterThomas(probabilities) {
  const n = probabilities.length || 1;
  const scaled = probabilities.map((p) => n * p);
  const mean = scaled.reduce((sum, value) => sum + value, 0) / n;
  const purity = n * probabilities.reduce((sum, p) => sum + p * p, 0);
  const bins = [0, 0, 0, 0, 0];
  const edges = [0.5, 1, 2, 4];
  for (const value of scaled) {
    let bucket = edges.length;
    for (let i = 0; i < edges.length; i++) {
      if (value < edges[i]) {
        bucket = i;
        break;
      }
    }
    bins[bucket] += 1;
  }
  return {
    mean: +mean.toFixed(6),
    purity: +purity.toFixed(6),
    bins,
    labels: ["0–0.5", "0.5–1", "1–2", "2–4", "4+"],
    n,
  };
}

export function engineMetrics(probabilities, elapsedMs) {
  const dense = probabilities.length;
  const sparse = probabilities.filter((p) => p > 1e-8).length;
  return {
    denseAmplitudes: dense,
    sparseAmplitudes: sparse,
    denseBytes: dense * 16,
    sparseBytes: sparse * 20,
    elapsedMs: Math.max(0, Math.round(elapsedMs)),
    note: "Local classical simulation. Not an IBM Quantum hardware job.",
  };
}

export function runSupremacy({ n = 4, depth = 4, seed = 1, noise = 0.05 } = {}) {
  const qubits = Math.max(2, Math.min(SUPREMACY_QUBITS, Math.round(Number(n) || 4)));
  const layers = Math.max(1, Math.min(12, Math.round(Number(depth) || 1)));
  const started = Date.now();
  const ops = randomCircuit(qubits, layers, seed);
  const ideal = simulate(qubits, ops);
  const elapsedMs = Date.now() - started;
  const noisy = mixNoise(ideal.probabilities, noise);
  const uniform = ideal.probabilities.map(() => 1 / ideal.probabilities.length);
  return {
    n: qubits,
    depth: layers,
    seed: Number(seed) || 1,
    noise: Math.max(0, Math.min(1, Number(noise) || 0)),
    ops,
    probabilities: ideal.probabilities,
    xebIdeal: linearXeb(ideal.probabilities, ideal.probabilities),
    xebNoisy: linearXeb(ideal.probabilities, noisy),
    xebUniform: linearXeb(ideal.probabilities, uniform),
    porter: porterThomas(ideal.probabilities),
    metrics: engineMetrics(ideal.probabilities, elapsedMs),
    score: scorePath(ideal.probabilities),
    note: "Local classical simulation. Not an IBM Quantum hardware job.",
  };
}

function qubitSpan(ops) {
  return ops.reduce((max, op) => Math.max(max, Number(op.q) || 0, Number(op.control) || 0), 0);
}

function pushGate(ops, gate, q, control, theta) {
  const name = gate === "cx" ? "cnot" : gate;
  if (!/^(h|x|y|z|s|t|cnot|cz|rx|ry|rz|measure)$/.test(name)) return;
  ops.push({
    gate: name,
    q: Number(q) || 0,
    control: Number(control) || 0,
    theta: Number(theta) || 0,
  });
}

export function parseOpenQASM(source) {
  const text = String(source || "");
  const qreg = text.match(/qreg\s+\w+\s*\[\s*(\d+)\s*\]/i);
  let n = qreg ? Number(qreg[1]) : 0;
  const ops = [];
  for (const raw of text.split(/[;\n]/)) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (!line || /^(OPENQASM|include|qreg|creg|barrier|gate)\b/i.test(line)) continue;
    let match;
    if (/^measure\s+\w+\s*->/i.test(line) && !/\[\s*\d+/.test(line)) {
      const count = n || 1;
      for (let i = 0; i < count; i++) pushGate(ops, "measure", i);
      continue;
    }
    if ((match = line.match(/^measure\s+\w+\s*\[\s*(\d+)\s*\]/i))) {
      pushGate(ops, "measure", match[1]);
      continue;
    }
    if ((match = line.match(/^(?:cx|cnot)\s+\w+\s*\[\s*(\d+)\s*\]\s*,\s*\w+\s*\[\s*(\d+)\s*\]/i))) {
      pushGate(ops, "cnot", match[2], match[1]);
      continue;
    }
    if ((match = line.match(/^cz\s+\w+\s*\[\s*(\d+)\s*\]\s*,\s*\w+\s*\[\s*(\d+)\s*\]/i))) {
      pushGate(ops, "cz", match[2], match[1]);
      continue;
    }
    if ((match = line.match(/^(rx|ry|rz)\s*\(\s*([-+eE0-9.]+)\s*\)\s+\w+\s*\[\s*(\d+)\s*\]/i))) {
      pushGate(ops, match[1].toLowerCase(), match[3], 0, match[2]);
      continue;
    }
    if ((match = line.match(/^(h|x|y|z|s|t)\s+\w+\s*\[\s*(\d+)\s*\]/i))) {
      pushGate(ops, match[1].toLowerCase(), match[2]);
    }
  }
  if (!ops.length) return null;
  if (!n) n = qubitSpan(ops) + 1;
  return finishCircuit(n, ops);
}

function parseJsonCircuit(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const list = Array.isArray(data) ? data : data.ops || data.gates || data.instructions || data.circuit;
  if (!Array.isArray(list)) return null;
  const ops = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const qubits = Array.isArray(item.qubits) ? item.qubits : [];
    const gate = String(item.gate || item.name || item.op || "").toLowerCase();
    const two = gate === "cx" || gate === "cnot" || gate === "cz";
    const q = item.q ?? item.target ?? item.qubit ?? qubits[two ? 1 : 0] ?? 0;
    const control = item.control ?? item.ctrl ?? (two ? qubits[0] : 0);
    const theta = item.theta ?? item.angle ?? (Array.isArray(item.params) ? item.params[0] : 0);
    pushGate(ops, gate, q, control, theta);
  }
  if (!ops.length) return null;
  const declared = Number(data.n || data.qubits || data.num_qubits) || 0;
  return finishCircuit(declared || qubitSpan(ops) + 1, ops);
}

function parsePythonCircuit(text) {
  const declared = text.match(/QuantumCircuit\(\s*(\d+)/i);
  const ops = [];
  const re = /\.(h|x|y|z|s|t|cx|cz|rx|ry|rz|measure)\(([^)]*)\)/gi;
  let match;
  while ((match = re.exec(text))) {
    const gate = match[1].toLowerCase();
    const args = match[2].split(",").map((part) => part.trim()).filter(Boolean);
    if (gate === "cx" || gate === "cz") {
      pushGate(ops, gate, args[1], args[0]);
    } else if (gate === "rx" || gate === "ry" || gate === "rz") {
      pushGate(ops, gate, args[1], 0, args[0]);
    } else if (gate === "measure" && args.length >= 2) {
      pushGate(ops, "measure", args[0]);
    } else if (gate !== "measure") {
      pushGate(ops, gate, args[0]);
    }
  }
  if (!ops.length) return null;
  const n = declared ? Number(declared[1]) : qubitSpan(ops) + 1;
  return finishCircuit(n, ops);
}

function finishCircuit(n, ops) {
  const qubits = Math.round(Number(n) || 0);
  if (qubits > MAX_QUBITS) {
    const error = new Error(`This circuit asks for ${qubits} qubits. The local engine runs up to ${MAX_QUBITS}.`);
    error.code = "too-many-qubits";
    throw error;
  }
  return { n: Math.max(qubits, qubitSpan(ops) + 1, 1), ops };
}

/**
 * @param {string} name
 * @param {string} text
 */
export function parseCircuitFile(name, text) {
  const file = String(name || "").toLowerCase();
  const body = String(text || "");
  if (!body.trim()) return null;
  if (file.endsWith(".json") || body.trim().startsWith("{") || body.trim().startsWith("[")) {
    const parsed = parseJsonCircuit(body);
    if (parsed) return parsed;
  }
  if (file.endsWith(".py") || /QuantumCircuit\s*\(/i.test(body)) {
    const parsed = parsePythonCircuit(body);
    if (parsed) return parsed;
  }
  if (file.endsWith(".qasm") || /OPENQASM|qreg\s+/i.test(body)) return parseOpenQASM(body);
  return null;
}

export function readerFallback(name) {
  return `${name || "That file"} stayed on this device. The backup reader is unavailable, so nothing was sent on.`;
}

export { MAX_QUBITS, SUPREMACY_QUBITS };
