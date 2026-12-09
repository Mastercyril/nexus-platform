// @ts-nocheck
/**
 * Universal Codex — one qubit per encoded bit.
 * θᵢ = bitᵢ × π/2 + grav × π/8
 * α = cos(θ), β = sin(θ)
 * The circuit applies RY(2θ), which prepares that state from |0⟩.
 * State names such as |Φ+⟩ are formula labels. The circuit does not entangle.
 */

const TOKEN_MAP = {
  QSAM: { supply: 350_000_000, price: 0.01, blockchain: "Solana", mint: "5nHg43TTkmCafvUPpjnvu57hWMRXUheN3CFdDuzdQM9x" },
  QBTC: { supply: 21_000_000, price: 0.001, blockchain: "Solana", mint: null },
  QLINK: { supply: 100_000_000, price: 0.005, blockchain: "Solana", mint: null },
  SCORE: { supply: 0, price: 0, blockchain: "internal", mint: null, desc: "Error Correction System" },
  ESCRT: { supply: 0, price: 0, blockchain: "internal", mint: null, desc: "Quantum Communication System" },
};

function bytesOf(data) {
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (typeof Buffer !== "undefined" && Buffer.isBuffer?.(data)) return new Uint8Array(data);
  if (data instanceof Uint8Array) return data;
  return new TextEncoder().encode(String(data ?? ""));
}

function trimNum(n) {
  const x = Math.abs(n) < 1e-12 ? 0 : n;
  return String(+x.toFixed(6));
}

export function bitToQbit(bit, gravFactor = 0) {
  const b = bit ? 1 : 0;
  const grav = Number(gravFactor) || 0;
  const theta = b * (Math.PI / 2) + grav * (Math.PI / 8);
  const alpha = Math.cos(theta);
  const beta = Math.sin(theta);
  let state;
  let label;
  if (grav === 0) {
    state = b === 0 ? "|0⟩" : "|1⟩";
    label = b === 0 ? "ground" : "excited";
  } else if (b === 0) {
    state = "|+⟩";
    label = "superposition";
  } else {
    state = "|Φ+⟩";
    label = "entangled";
  }
  return { bit: b, theta, alpha, beta, state, label, labelSource: "formula" };
}

export function encode(data, gravFactor = 0) {
  const bytes = bytesOf(data);
  let binary = "";
  for (const byte of bytes) binary += byte.toString(2).padStart(8, "0");
  const qbits = binary.split("").map((ch) => bitToQbit(Number(ch), gravFactor));
  const n = qbits.length;
  const hasSuperposition = Number(gravFactor) > 0;
  let fp = 0;
  for (const q of qbits) fp = ((fp << 5) - fp + Math.round(q.theta * 1e9)) | 0;
  const fingerprint = (fp >>> 0).toString(16).padStart(8, "0");
  const dataStr = typeof data === "string" ? data : new TextDecoder().decode(bytes);
  let hash = 0;
  for (let i = 0; i < dataStr.length; i++) hash = ((hash << 5) - hash + dataStr.charCodeAt(i)) | 0;
  const quantumHash = fingerprint + (hash >>> 0).toString(16).padStart(8, "0") + fingerprint;
  return {
    input: dataStr,
    binary,
    qbits,
    bitCount: n,
    qubitCount: n,
    byteCount: bytes.length,
    gravFactor: Number(gravFactor) || 0,
    hilbertExpr: hasSuperposition ? `2^${n}` : String(n),
    hilbertDim: !hasSuperposition ? n : n > 40 ? null : 2 ** n,
    quantumStates: hasSuperposition ? `2^${n}` : String(n),
    hasSuperposition,
    entangledPairs: 0,
    fingerprint,
    quantumHash,
    formula: `θ_i = bit_i × π/2 + ${Number(gravFactor) || 0} × π/8`,
  };
}

export function decode(encoded) {
  const bits = encoded.qbits.map((q) => q.bit).join("");
  const bytes = [];
  for (let i = 0; i < bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return new TextDecoder().decode(new Uint8Array(bytes));
}

export function encodeToken(tokenName, gravFactor = 0.5) {
  const token = String(tokenName || "").toUpperCase();
  const encoded = encode(token, gravFactor);
  return {
    ...encoded,
    token,
    tokenInfo: TOKEN_MAP[token] || {},
    codexFormula: encoded.formula,
    quantumFingerprint: encoded.fingerprint,
    verificationHash: encoded.quantumHash,
  };
}

function binaryEntropy(p) {
  if (p <= 1e-15 || p >= 1 - 1e-15) return 0;
  return -p * Math.log2(p) - (1 - p) * Math.log2(1 - p);
}

function expectations(theta) {
  const a = Math.cos(theta);
  const b = Math.sin(theta);
  return { z: a * a - b * b, x: 2 * a * b };
}

/** CHSH on two independent encoded qubits. A product state cannot exceed 2. */
export function productChsh(theta0, theta1) {
  const q0 = expectations(theta0);
  const q1 = expectations(theta1);
  const zz = q0.z * q1.z;
  const zx = q0.z * q1.x;
  const xz = q0.x * q1.z;
  const xx = q0.x * q1.x;
  const s2 = Math.SQRT2;
  const ab = (zz + zx) / s2;
  const abp = (zz - zx) / s2;
  const apb = (xz + xx) / s2;
  const apbp = (xz - xx) / s2;
  return ab + abp + apb - apbp;
}

function meanFidelity(qbits) {
  if (!qbits.length) return 1;
  let sum = 0;
  for (const q of qbits) {
    const a = Math.cos(q.theta);
    const b = Math.sin(q.theta);
    const overlap = a * q.alpha + b * q.beta;
    sum += overlap * overlap;
  }
  return sum / qbits.length;
}

export function analyze(encoded) {
  const n = encoded.bitCount;
  const has = encoded.hasSuperposition;
  const ratio = !has || n === 0 ? 1 : n > 40 ? null : 2 ** n / n;
  let entropy = 0;
  for (const q of encoded.qbits) entropy += binaryEntropy(Math.min(1, Math.max(0, q.beta * q.beta)));
  const qas = n ? Math.max(0, Math.min(1, 1 - entropy / n)) : 0;
  const chshS = n >= 2 ? productChsh(encoded.qbits[0].theta, encoded.qbits[1].theta) : 0;
  const fidelity = meanFidelity(encoded.qbits);
  return {
    classicalBits: n,
    qubitCount: n,
    quantumStates: { value: encoded.quantumStates, source: "formula", note: "Counted Hilbert dimension, not a sampled statevector." },
    speedup: {
      value: ratio,
      expression: has ? `2^${n}/${n}` : "1",
      source: "formula",
      label: "Formula, not a simulation",
      note: "Hilbert-state ratio 2^n/n. Not a measured runtime speedup.",
    },
    entropy: {
      value: +entropy.toFixed(4),
      source: "simulation",
      note: "Shannon entropy of the product-state measurement distribution, in bits.",
    },
    chsh: {
      S: +chshS.toFixed(4),
      violation: chshS > 2.001,
      source: "simulation",
      note: "CHSH on the first two encoded qubits. The circuit is a product of RY gates, so it does not create a Bell pair.",
    },
    quantumAdvantageScore: {
      value: +qas.toFixed(4),
      source: "simulation",
      note: "1 minus the mean binary entropy of the encoded qubits. Not the legacy 0.96 constant.",
    },
    fidelity: {
      value: +fidelity.toFixed(6),
      source: "simulation",
      note: "Overlap of each RY(2θ)|0⟩ with the Codex amplitudes.",
    },
    errorSuppression: {
      value: null,
      source: "not-simulated",
      note: "No error-suppression experiment is run.",
    },
    formulaClaims: {
      stateLabels: "formula",
      legacyChshS: { value: has ? 2.781 : 2, source: "formula", note: "Historical constant. Not this circuit." },
      legacyQas: { value: has ? 0.96 : 0.5, source: "formula", note: "Historical constant. The reported QAS is the simulated one." },
      legacyFidelity: { value: 0.9973, source: "formula", note: "Historical constant. The reported fidelity is the simulated overlap." },
      legacyErrorSuppression: { value: 348, source: "formula", note: "Historical constant. Not simulated." },
    },
  };
}

/** One qubit per encoded bit. QSAM (4 bytes) is 32 qubits, not 4. */
export function toQASM(encoded) {
  const n = encoded.qbits.length;
  if (n !== encoded.bitCount) {
    throw new Error(`qubit count ${n} does not match bit count ${encoded.bitCount}`);
  }
  if (n === 0) {
    return 'OPENQASM 2.0;\ninclude "qelib1.inc";\n// 0 encoded bits — no qubits\n';
  }
  const lines = [
    "OPENQASM 2.0;",
    'include "qelib1.inc";',
    `// Universal Codex: ${n} qubits for ${n} encoded bits. Not truncated.`,
    `qreg q[${n}];`,
    `creg c[${n}];`,
  ];
  for (let i = 0; i < n; i++) {
    lines.push(`ry(${trimNum(2 * encoded.qbits[i].theta)}) q[${i}];`);
  }
  lines.push("measure q -> c;");
  return lines.join("\n");
}

export function toReport(encoded) {
  const analysis = analyze(encoded);
  const lines = [];
  lines.push("═══════════════════════════════════════════════");
  lines.push("  QUANTUM BIT ENCODER — Universal Codex");
  lines.push("  13th Chamber LLC");
  lines.push("═══════════════════════════════════════════════");
  lines.push("");
  lines.push(`Input: "${encoded.input}"`);
  lines.push(`Binary: ${encoded.binary}`);
  lines.push(`Bits: ${encoded.bitCount}`);
  lines.push(`Qubits: ${encoded.qubitCount}`);
  lines.push(`Bytes: ${encoded.byteCount}`);
  lines.push(`Gravitational factor: ${encoded.gravFactor}`);
  lines.push(`Formula: ${encoded.formula}`);
  lines.push("");
  lines.push("─── QUANTUM BIT STREAM ───");
  lines.push("State names are formula labels. The circuit is one RY per bit.");
  lines.push("");
  const disp = Math.min(encoded.qbits.length, 64);
  for (let i = 0; i < disp; i++) {
    const q = encoded.qbits[i];
    lines.push(
      `Bit ${String(i).padStart(3, "0")}: ${q.bit} → ${q.state} (${q.label}, formula) θ=${q.theta.toFixed(6)} α=${q.alpha.toFixed(4)} β=${q.beta.toFixed(4)}`,
    );
  }
  if (encoded.qbits.length > 64) lines.push(`... and ${encoded.qbits.length - 64} more bits`);
  lines.push("");
  lines.push("─── SIMULATED ───");
  lines.push(`Entropy: ${analysis.entropy.value} bits (${analysis.entropy.source})`);
  lines.push(`CHSH S: ${analysis.chsh.S} (${analysis.chsh.source}) violation: ${analysis.chsh.violation ? "YES" : "NO"}`);
  lines.push(analysis.chsh.note);
  lines.push(`QAS: ${analysis.quantumAdvantageScore.value} (${analysis.quantumAdvantageScore.source})`);
  lines.push(`Fidelity: ${(analysis.fidelity.value * 100).toFixed(2)}% (${analysis.fidelity.source})`);
  lines.push(`Error suppression: not simulated`);
  lines.push("");
  lines.push("─── FORMULA, NOT A SIMULATION ───");
  lines.push(`Speedup: ${analysis.speedup.expression} (${analysis.speedup.source})`);
  lines.push(analysis.speedup.note);
  lines.push(`Quantum states: ${encoded.quantumStates} (formula)`);
  lines.push(`Legacy CHSH constant S=${analysis.formulaClaims.legacyChshS.value} is a formula, not this circuit.`);
  lines.push("");
  lines.push("─── FINGERPRINT ───");
  lines.push(`Ghost fingerprint: 0x${encoded.fingerprint}`);
  lines.push(`Quantum hash: 0x${encoded.quantumHash}`);
  return lines.join("\n");
}

export function productCounts(encoded, shots = 1024) {
  const n = Math.min(encoded.qbits.length, 8);
  if (!n) return {};
  const total = 1 << n;
  const probs = new Array(total).fill(1);
  for (let i = 0; i < n; i++) {
    const p1 = encoded.qbits[i].beta ** 2;
    const p0 = encoded.qbits[i].alpha ** 2;
    for (let s = 0; s < total; s++) {
      const bit = (s >> (n - 1 - i)) & 1;
      probs[s] *= bit ? p1 : p0;
    }
  }
  const counts = {};
  let assigned = 0;
  for (let s = 0; s < total; s++) {
    const c = Math.round(probs[s] * shots);
    if (c > 0) {
      counts[s.toString(2).padStart(n, "0")] = c;
      assigned += c;
    }
  }
  const keys = Object.keys(counts);
  if (keys.length && assigned !== shots) counts[keys[0]] += shots - assigned;
  return { shots, qubits: n, source: "simulation", note: `Product-state ideal counts on the first ${n} qubits.`, counts };
}

function summarize(encoded) {
  return {
    input: encoded.input,
    binary: encoded.binary,
    bitCount: encoded.bitCount,
    qubitCount: encoded.qubitCount,
    byteCount: encoded.byteCount,
    gravFactor: encoded.gravFactor,
    formula: encoded.formula,
    fingerprint: encoded.fingerprint,
    quantumHash: encoded.quantumHash,
    quantumStates: encoded.quantumStates,
    hasSuperposition: encoded.hasSuperposition,
    qbits: encoded.qbits.slice(0, 64).map((q) => ({
      bit: q.bit,
      theta: q.theta,
      alpha: q.alpha,
      beta: q.beta,
      state: q.state,
      label: q.label,
      labelSource: q.labelSource,
    })),
  };
}

export function runLocal(opts = {}) {
  const input = String(opts.input ?? opts.q ?? opts.text ?? "QSAM");
  const grav = Number(opts.grav ?? opts.gravFactor ?? 0);
  const g = Number.isFinite(grav) ? grav : 0;
  const mode = String(opts.mode || "token");
  const encoded = mode === "token" ? encodeToken(input, g) : encode(input, g);
  const analysis = analyze(encoded);
  const qasm = toQASM(encoded);
  let report = toReport(encoded);
  let counts;
  if (mode === "counts") {
    counts = productCounts(encoded, 1024);
    report += `\n\n─── SIMULATED COUNTS ───\n${JSON.stringify(counts, null, 2)}`;
  }
  if (mode === "qasm") {
    report = `qubits ${encoded.qubitCount} = bits ${encoded.bitCount}\n\n${qasm}`;
  }
  if (mode === "analyze") {
    report += `\n\n─── ANALYSIS ───\n${JSON.stringify(analysis, null, 2)}`;
  }
  return {
    ok: true,
    op: "local",
    ibm: false,
    calledIbm: false,
    engine: "universal-codex",
    mode,
    bitCount: encoded.bitCount,
    qubitCount: encoded.qubitCount,
    qasm,
    report,
    analysis,
    counts: counts || null,
    encoded: summarize(encoded),
  };
}

export function tryMath(text) {
  const raw = String(text || "");
  const collapsed = raw.replace(/\s+/g, "");
  const linear = collapsed.match(/(-?\d*\.?\d*)x([+-]\d+\.?\d*)?=(-?\d+\.?\d*)/i);
  if (linear && /x/i.test(collapsed) && collapsed.includes("=")) {
    const aRaw = linear[1];
    const a = aRaw === "" || aRaw === "+" ? 1 : aRaw === "-" ? -1 : Number(aRaw);
    const b = linear[2] ? Number(linear[2]) : 0;
    const c = Number(linear[3]);
    if (Number.isFinite(a) && a !== 0 && Number.isFinite(b) && Number.isFinite(c)) {
      const result = (c - b) / a;
      return { kind: "equation", expression: `${a}*x + ${b} = ${c}`, result, source: "calculated" };
    }
  }
  const found = raw.match(/-?\d+(?:\.\d+)?(?:\s*[+\-*/]\s*-?\d+(?:\.\d+)?)+/);
  if (!found) return null;
  const expr = found[0].replace(/\s+/g, "");
  if (!/^[\d+\-*/.]+$/.test(expr) || expr.length > 80) return null;
  let result;
  try {
    result = Function(`"use strict"; return (${expr})`)();
  } catch {
    return null;
  }
  if (typeof result !== "number" || !Number.isFinite(result)) return null;
  return { kind: "arithmetic", expression: expr, result, source: "calculated" };
}

/** True only when the caller explicitly opts into IBM. */
export function ibmRequested(flag) {
  return flag === true || flag === 1 || flag === "1" || flag === "true";
}
