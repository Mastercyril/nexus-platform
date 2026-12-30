/**
 * Hardware experiment that Nexus builds, submits, and scores by itself.
 * One job, eight circuits written in the native gates rz, sx, cz on physical qubits:
 *   0    QSAM, original angles
 *   1    QSAM, scaled offset (readable by plain majority)
 *   2-5  CHSH, four measurement settings on one Bell pair
 *   6-7  six-qubit GHZ state, measured in Z and in X
 * Pass rules are fixed here, before any data exists.
 */
const PI = Math.PI;
const CHAIN = 6;
export const EXPERIMENT_TAG = "nexus-exp-v1";
const TAG_PREFIX = "nexus-bits-";
const CHSH = [
  [0, PI / 4],
  [0, -PI / 4],
  [PI / 2, PI / 4],
  [PI / 2, -PI / 4],
];

export function messageBits(message) {
  const text = String(message ?? "QAI");
  if (!/^[\x20-\x7e]{1,4}$/.test(text)) throw new RangeError("message must be 1 to 4 plain ASCII characters");
  return [...text].map((c) => c.charCodeAt(0).toString(2).padStart(8, "0")).join("");
}

const qsamG = (i, n) => 1 / (((i + 1) / n) ** 2 + 0.1);
/** g is always below 10, so the scaled offset stays inside (0, pi/2). */
export function qsamOffset(i, n, scaled) {
  return scaled ? (qsamG(i, n) / 10) * (PI / 2) : (qsamG(i, n) * PI) / 8;
}
const pOne = (theta) => Math.sin(theta / 2) ** 2;

const num = (x) => Number(x.toFixed(10));
export const rz = (t, q) => `rz(${num(t)}) $${q};`;
export const ry = (t, q) => [`sx $${q};`, `rz(${num(t + PI)}) $${q};`, `sx $${q};`, `rz(${num(PI)}) $${q};`];
export const h = (q) => [`rz(${num(PI / 2)}) $${q};`, `sx $${q};`, `rz(${num(PI / 2)}) $${q};`];
export const cx = (a, b) => [...h(b), `cz $${a}, $${b};`, ...h(b)];
export function program(ops, qubits) {
  return [
    "OPENQASM 3.0;",
    'include "stdgates.inc";',
    `bit[${qubits.length}] c;`,
    ...ops,
    `barrier ${qubits.map((q) => `$${q}`).join(", ")};`,
    ...qubits.map((q, i) => `c[${i}] = measure $${q};`),
  ].join("\n");
}

export function qsamCircuit(bits, qubits, scaled) {
  const n = bits.length;
  const data = qubits.slice(0, n);
  if (data.length < n) throw new Error("Not enough qubits on this backend");
  return program(data.flatMap((q, i) => ry(Number(bits[i]) * (PI / 2) + qsamOffset(i, n, scaled), q)), data);
}

export function buildExperiment({ bits, chain, dataQubits }) {
  if (chain.length !== CHAIN) throw new Error("Not enough connected qubits on this backend");
  const [a, b] = chain;
  const bell = [...h(a), ...cx(a, b)];
  const ghz = [...h(a), ...chain.slice(1).flatMap((q, i) => cx(chain[i], q))];
  return [
    qsamCircuit(bits, dataQubits, false),
    qsamCircuit(bits, dataQubits, true),
    ...CHSH.map(([x, y]) => program([...bell, ...ry(-x, a), ...ry(-y, b)], [a, b])),
    program(ghz, chain),
    program([...ghz, ...chain.flatMap(h)], chain),
  ];
}

function calibration(properties) {
  const readout = new Map();
  (properties?.qubits || []).forEach((list, q) => {
    const v = (Array.isArray(list) ? list : []).find((p) => p.name === "readout_error")?.value;
    if (Number.isFinite(v)) readout.set(q, v);
  });
  const cz = new Map();
  for (const g of properties?.gates || []) {
    if (g.gate !== "cz" || g.qubits?.length !== 2) continue;
    const v = g.parameters?.find((p) => p.name === "gate_error")?.value;
    if (Number.isFinite(v)) cz.set([...g.qubits].sort((x, y) => x - y).join("-"), v);
  }
  return { readout, cz };
}

function neighbours(configuration) {
  const map = configuration?.coupling_map;
  if (!Array.isArray(map) || !map.length) throw new Error("Backend connectivity is unavailable");
  const near = new Map();
  for (const [x, y] of map) {
    if (!near.has(x)) near.set(x, new Set());
    if (!near.has(y)) near.set(y, new Set());
    near.get(x).add(y);
    near.get(y).add(x);
  }
  return near;
}

/** Line of connected qubits with the lowest total two-qubit and readout error. */
export function chooseChain(configuration, properties, length) {
  const near = neighbours(configuration);
  const { readout, cz } = calibration(properties);
  const ro = (q) => readout.get(q) ?? 0.05;
  const edge = (x, y) => cz.get([x, y].sort((p, q) => p - q).join("-")) ?? 0.05;
  let best = null;
  const walk = (path, cost) => {
    if (best && cost >= best.cost) return;
    if (path.length === length) {
      best = { path, cost };
      return;
    }
    const last = path[path.length - 1];
    for (const q of near.get(last)) if (!path.includes(q)) walk([...path, q], cost + edge(last, q) + ro(q));
  };
  for (const q of near.keys()) walk([q], ro(q));
  if (!best) throw new Error(`No line of ${length} connected qubits on this backend`);
  return best.path;
}

export function chooseData(configuration, properties, n) {
  const { readout } = calibration(properties);
  const ro = (q) => readout.get(q) ?? 0.05;
  return [...neighbours(configuration).keys()].sort((x, y) => ro(x) - ro(y) || x - y).slice(0, n);
}

export function chooseQubits(configuration, properties, n) {
  return {
    chain: chooseChain(configuration, properties, CHAIN),
    dataQubits: chooseData(configuration, properties, n),
  };
}

export function experimentTags(bits, tag = EXPERIMENT_TAG) {
  return [tag, TAG_PREFIX + bits];
}
export function bitsFromTags(tags) {
  const tag = (Array.isArray(tags) ? tags : []).find((t) => /^nexus-bits-[01]{8,32}$/.test(t));
  return tag ? tag.slice(TAG_PREFIX.length) : null;
}

const toText = (bits) =>
  (bits.match(/.{8}/g) || []).map((b) => String.fromCharCode(parseInt(b, 2))).join("").replace(/[^\x20-\x7e]/g, "?");
const errors = (a, b) => [...a].filter((x, i) => x !== b[i]).length;
export const r4 = (x) => Number(x.toFixed(4));

export function readSamples(results, expected) {
  const samples = (results || []).map((r) => {
    const s = r?.data?.c?.samples;
    if (!Array.isArray(s) || !s.length) throw new Error("IBM result has no samples for register c");
    return s.map((v) => BigInt(v));
  });
  if (samples.length !== expected) throw new Error("This job is not a Nexus experiment");
  return samples;
}

export function parity(s, width) {
  let sum = 0;
  for (const v of s) {
    let odd = 0;
    for (let i = 0; i < width; i++) odd ^= Number((v >> BigInt(i)) & 1n);
    sum += odd ? -1 : 1;
  }
  const mean = sum / s.length;
  return { mean, se: Math.sqrt(Math.max(0, 1 - mean * mean) / s.length) };
}

/** sent is used only after decoding, to count errors. */
export function scoreQsam(s, sent, scaled) {
  const n = sent.length;
  const p = Array.from(
    { length: n },
    (_, i) => s.reduce((k, v) => k + Number((v >> BigInt(i)) & 1n), 0) / s.length,
  );
  const ideal = p.map((_, i) => {
    const o = qsamOffset(i, n, scaled);
    return { zero: pOne(o), one: pOne(o + PI / 2) };
  });
  const decoded = p.map((v, i) => (Math.abs(v - ideal[i].one) < Math.abs(v - ideal[i].zero) ? "1" : "0")).join("");
  const majority = p.map((v) => (v > 0.5 ? "1" : "0")).join("");
  return {
    decoded,
    text: toText(decoded),
    bit_errors: errors(decoded, sent),
    majority_bit_errors: errors(majority, sent),
    smallest_ideal_gap: r4(Math.min(...ideal.map((g) => Math.abs(g.one - g.zero)))),
    p1: p.map(r4),
  };
}

/** Stabilizer lower bound on GHZ fidelity: P(all equal) + (1 + <X...X>) / 2 - 1. */
export function scoreGhz(zSamples, xSamples, width) {
  const full = (1n << BigInt(width)) - 1n;
  const pop = zSamples.filter((v) => v === 0n || v === full).length / zSamples.length;
  const popSe = Math.sqrt((pop * (1 - pop)) / zSamples.length);
  const x = parity(xSamples, width);
  const bound = pop + (1 + x.mean) / 2 - 1;
  const boundSe = Math.sqrt(popSe ** 2 + (x.se / 2) ** 2);
  return {
    qubits: width,
    all_same_fraction: r4(pop),
    x_parity: r4(x.mean),
    fidelity_at_least: r4(bound),
    standard_error: r4(boundSe),
    pass: bound - 3 * boundSe > 0.5,
  };
}

export function scoreExperiment(results, sent) {
  const samples = readSamples(results, 8);
  const original = scoreQsam(samples[0], sent, false);
  const scaled = scoreQsam(samples[1], sent, true);

  const e = samples.slice(2, 6).map((s) => parity(s, 2));
  const S = e[0].mean + e[1].mean + e[2].mean - e[3].mean;
  const Sse = Math.sqrt(e.reduce((k, x) => k + x.se ** 2, 0));

  return {
    execution: "real hardware",
    shots_per_circuit: samples[0].length,
    sent_bits: sent,
    sent_text: toText(sent),
    qsam_original: original,
    qsam_scaled: scaled,
    chsh: {
      S: r4(S),
      standard_error: r4(Sse),
      classical_limit: 2,
      quantum_limit: 2.8284,
      correlations: e.map((v) => r4(v.mean)),
      pass: S - 3 * Sse > 2,
    },
    ghz: scoreGhz(samples[6], samples[7], CHAIN),
    pass_rules: {
      qsam: "0 bit errors",
      chsh: "S above 2 by more than 3 standard errors",
      ghz: "fidelity lower bound above 0.5 by more than 3 standard errors",
    },
    limits: [
      "Raw counts, no error mitigation",
      "CHSH here is not loophole-free",
      "No speedup over classical computing is tested",
    ],
  };
}
