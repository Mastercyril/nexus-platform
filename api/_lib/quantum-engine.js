// Generated from quantum-calculator/src/engine.ts by scripts/emit-quantum-engine.mjs. Do not edit.
// Local classical quantum-circuit simulator for the Nexus Quantum Calculator.
// Dense state vector for n <= 16. Sparse Map of non-zero amplitudes for n > 16.
// This module never contacts IBM. /api/quantum is the only path that can submit a job.

                          
             
             
 

                                                               

export const GATE_NAMES = ["H", "X", "Y", "Z", "S", "T", "CX", "Ry", "Rz", "CACP", "CPAR", "AQBB"]         ;
                                                   

                              
              
                          
                   
                 
               
 

                           
                    
                      
                
 

/** Values produced by evolving and sampling the state. */
                                  
                  
                
                                 
                                        
                                  
                        
                            
                          
                       
                    
                  
 

/**
 * Prototype display scores kept for API compatibility.
 * escortSuppression, scoreFidelity, scoreDepthReduction, chamberScore, and chshS
 * are constants. nEffective and quantumAdvantage are formulas of n.
 * None of them are measurements of the circuit that just ran.
 */
                                
                            
                        
                              
                       
                
                     
                           
 

                                                                     

                                  
             
               
                  
                
                       
               
                                                                                         
                  
 

                           
                 
                
                               
                
                 
 

export const DENSE_MAX = 16;
export const SPARSE_CAP = 1_500_000;
const AMP_EPS = 1e-18;
const PROB_LIST_CAP = 64;
const TOP_STATE_CAP = 12;

const ZERO          = { re: 0, im: 0 };

export function cMul(a         , b         )          {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re,
  };
}

export function cAdd(a         , b         )          {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function cAbs2(a         )         {
  return a.re * a.re + a.im * a.im;
}

export function hilbertStr(n        )         {
  if (n <= DENSE_MAX) return String(2 ** n);
  return `2^${n}`;
}

/** Qubit 0 is the leftmost character. */
export function formatBitString(index                 , n        )         {
  const v = BigInt(index);
  let s = "";
  for (let q = 0; q < n; q++) s += (v >> BigInt(q)) & 1n ? "1" : "0";
  return s;
}

export function ryGate(theta        )          {
  const c = Math.cos(theta / 2);
  const s = Math.sin(theta / 2);
  return [
    [{ re: c, im: 0 }, { re: -s, im: 0 }],
    [{ re: s, im: 0 }, { re: c, im: 0 }],
  ];
}

export function rzGate(phi        )          {
  const half = phi / 2;
  return [
    [{ re: Math.cos(-half), im: Math.sin(-half) }, { re: 0, im: 0 }],
    [{ re: 0, im: 0 }, { re: Math.cos(half), im: Math.sin(half) }],
  ];
}

export function phaseGate(phi        )          {
  return [
    [{ re: 1, im: 0 }, { re: 0, im: 0 }],
    [{ re: 0, im: 0 }, { re: Math.cos(phi), im: Math.sin(phi) }],
  ];
}

export function matMul(a         , b         )          {
  const out          = [
    [ZERO, ZERO],
    [ZERO, ZERO],
  ];
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      let acc = ZERO;
      for (let k = 0; k < 2; k++) acc = cAdd(acc, cMul(a[i][k], b[k][j]));
      out[i][j] = acc;
    }
  }
  return out;
}

const INV_SQRT2 = 1 / Math.sqrt(2);

const H          = [
  [{ re: INV_SQRT2, im: 0 }, { re: INV_SQRT2, im: 0 }],
  [{ re: INV_SQRT2, im: 0 }, { re: -INV_SQRT2, im: 0 }],
];

const X          = [
  [{ re: 0, im: 0 }, { re: 1, im: 0 }],
  [{ re: 1, im: 0 }, { re: 0, im: 0 }],
];

const Y          = [
  [{ re: 0, im: 0 }, { re: 0, im: -1 }],
  [{ re: 0, im: 1 }, { re: 0, im: 0 }],
];

const Z          = [
  [{ re: 1, im: 0 }, { re: 0, im: 0 }],
  [{ re: 0, im: 0 }, { re: -1, im: 0 }],
];

const S = phaseGate(Math.PI / 2);
const T = phaseGate(Math.PI / 4);
const CACP = phaseGate(Math.PI / 3);
const CPAR = ryGate(Math.PI / 5);
/** AQBB is a fixed local unitary: Ry(π/5) followed by Rz(π/3). */
const AQBB = matMul(rzGate(Math.PI / 3), ryGate(Math.PI / 5));

export const GATES                             = {
  H: { name: "H", qubits: 1, label: "H", detail: "Hadamard" },
  X: { name: "X", qubits: 1, label: "X", detail: "Pauli X" },
  Y: { name: "Y", qubits: 1, label: "Y", detail: "Pauli Y" },
  Z: { name: "Z", qubits: 1, label: "Z", detail: "Pauli Z" },
  S: { name: "S", qubits: 1, label: "S", detail: "Phase π/2" },
  T: { name: "T", qubits: 1, label: "T", detail: "Phase π/4" },
  CX: { name: "CX", qubits: 2, label: "CX", detail: "CNOT [control, target]" },
  Ry: { name: "Ry", qubits: 1, parametric: "theta", label: "Ry", detail: "Rotation about Y" },
  Rz: { name: "Rz", qubits: 1, parametric: "phi", label: "Rz", detail: "Rotation about Z" },
  CACP: { name: "CACP", qubits: 1, label: "CACP", detail: "13th Chamber phase π/3" },
  CPAR: { name: "CPAR", qubits: 1, label: "CPAR", detail: "13th Chamber rotation π/5" },
  AQBB: { name: "AQBB", qubits: 1, label: "AQBB", detail: "Ry(π/5) then Rz(π/3)" },
};

export function resolveMatrix(gate             )                 {
  switch (gate.name) {
    case "H":
      return H;
    case "X":
      return X;
    case "Y":
      return Y;
    case "Z":
      return Z;
    case "S":
      return S;
    case "T":
      return T;
    case "CACP":
      return CACP;
    case "CPAR":
      return CPAR;
    case "AQBB":
      return AQBB;
    case "Ry":
      return ryGate(gate.theta ?? 0);
    case "Rz":
      return rzGate(gate.phi ?? gate.theta ?? 0);
    case "CX":
      return null;
    default:
      throw new Error(`Unknown gate ${gate.name}`);
  }
}

export const DISPLAY_SCORE_CONSTANTS = {
  escortSuppression: 348,
  scoreFidelity: 98.5,
  scoreDepthReduction: 48,
  chamberScore: 99.9,
  chshS: 2.78,
}         ;

export function displayScores(nQubits        )                {
  return {
    ...DISPLAY_SCORE_CONSTANTS,
    nEffective: Math.round(nQubits * 1.76),
    quantumAdvantage: Math.min(1000, 1.85 ** (nQubits / 10)),
  };
}

                                                                      
                                                                                   
                                                

export function createState(nQubits        )           {
  if (!Number.isInteger(nQubits) || nQubits < 1 || nQubits > 256) {
    throw new Error(`nQubits must be an integer from 1 to 256 (got ${nQubits})`);
  }
  if (nQubits <= DENSE_MAX) {
    const amp            = new Array(1 << nQubits);
    for (let i = 0; i < amp.length; i++) amp[i] = { re: 0, im: 0 };
    amp[0] = { re: 1, im: 0 };
    return { kind: "dense", n: nQubits, amp };
  }
  const amp = new Map                 ();
  amp.set(0n, { re: 1, im: 0 });
  return { kind: "sparse", n: nQubits, amp };
}

function assertQubit(n        , q        , label        )       {
  if (!Number.isInteger(q) || q < 0 || q >= n) {
    throw new Error(`${label} qubit ${q} is outside 0..${n - 1}`);
  }
}

function applyMatrixDense(amp           , q        , m         )       {
  const bit = 1 << q;
  for (let i = 0; i < amp.length; i++) {
    if (i & bit) continue;
    const j = i | bit;
    const a = amp[i];
    const b = amp[j];
    amp[i] = cAdd(cMul(m[0][0], a), cMul(m[0][1], b));
    amp[j] = cAdd(cMul(m[1][0], a), cMul(m[1][1], b));
  }
}

function applyCXDense(amp           , control        , target        )       {
  const cb = 1 << control;
  const tb = 1 << target;
  for (let i = 0; i < amp.length; i++) {
    if ((i & cb) !== 0 && (i & tb) === 0) {
      const j = i | tb;
      const tmp = amp[i];
      amp[i] = amp[j];
      amp[j] = tmp;
    }
  }
}

function applyMatrixSparse(amp                      , q        , m         )                       {
  const bit = 1n << BigInt(q);
  const next = new Map                 ();
  const seen = new Set        ();
  for (const key of amp.keys()) {
    const i0 = key & ~bit;
    if (seen.has(i0)) continue;
    seen.add(i0);
    const i1 = i0 | bit;
    const a = amp.get(i0) ?? ZERO;
    const b = amp.get(i1) ?? ZERO;
    const n0 = cAdd(cMul(m[0][0], a), cMul(m[0][1], b));
    const n1 = cAdd(cMul(m[1][0], a), cMul(m[1][1], b));
    if (cAbs2(n0) > AMP_EPS) next.set(i0, n0);
    if (cAbs2(n1) > AMP_EPS) next.set(i1, n1);
  }
  return next;
}

function applyCXSparse(amp                      , control        , target        )                       {
  const cb = 1n << BigInt(control);
  const tb = 1n << BigInt(target);
  const next = new Map                 ();
  for (const [i, a] of amp) {
    const j = (i & cb) !== 0n ? i ^ tb : i;
    const prev = next.get(j);
    if (!prev) {
      if (cAbs2(a) > AMP_EPS) next.set(j, a);
      continue;
    }
    const sum = cAdd(prev, a);
    if (cAbs2(sum) > AMP_EPS) next.set(j, sum);
    else next.delete(j);
  }
  return next;
}

export function applyGate(state          , gate             )           {
  const spec = GATES[gate.name            ];
  if (!spec) throw new Error(`Unknown gate ${gate.name}`);
  if (!gate.qubits || gate.qubits.length !== spec.qubits) {
    throw new Error(`${gate.name} expects ${spec.qubits} qubit index${spec.qubits === 1 ? "" : "es"}`);
  }
  gate.qubits.forEach((q, i) => assertQubit(state.n, q, i === 0 ? "Control/target" : "Target"));
  if (gate.name === "CX") {
    const [control, target] = gate.qubits;
    if (control === target) throw new Error("CX control and target must be different qubits");
    if (state.kind === "dense") applyCXDense(state.amp, control, target);
    else state.amp = applyCXSparse(state.amp, control, target);
  } else {
    const matrix = resolveMatrix(gate);
    if (!matrix) throw new Error(`No matrix for ${gate.name}`);
    const q = gate.qubits[0];
    if (state.kind === "dense") applyMatrixDense(state.amp, q, matrix);
    else state.amp = applyMatrixSparse(state.amp, q, matrix);
  }
  if (state.kind === "sparse" && state.amp.size > SPARSE_CAP) {
    throw new Error(
      `Sparse simulator stopped at ${state.amp.size.toLocaleString()} active states (cap ${SPARSE_CAP.toLocaleString()}). This circuit is too wide to store. Structured circuits such as GHZ stay near 2 states. No result was invented for the unfinished run.`,
    );
  }
  return state;
}

export function evolve(nQubits        , gates               )           {
  let state = createState(nQubits);
  for (const gate of gates) state = applyGate(state, gate);
  return state;
}

export function readAmplitude(state          , index                 )          {
  if (state.kind === "dense") return state.amp[Number(index)] ?? ZERO;
  return state.amp.get(BigInt(index)) ?? ZERO;
}

                   
                    
            
 

function probabilityRows(state          )            {
  const rows            = [];
  if (state.kind === "dense") {
    for (let i = 0; i < state.amp.length; i++) {
      const p = cAbs2(state.amp[i]);
      if (p > AMP_EPS) rows.push({ bitstring: formatBitString(i, state.n), p });
    }
  } else {
    for (const [index, amp] of state.amp) {
      const p = cAbs2(amp);
      if (p > AMP_EPS) rows.push({ bitstring: formatBitString(index, state.n), p });
    }
  }
  if (rows.length === 0) rows.push({ bitstring: formatBitString(0, state.n), p: 1 });
  let mass = 0;
  for (const row of rows) mass += row.p;
  const scale = mass > 0 ? 1 / mass : 1;
  for (const row of rows) row.p *= scale;
  rows.sort((a, b) => b.p - a.p || (a.bitstring < b.bitstring ? -1 : 1));
  return rows;
}

function sampleCounts(rows           , shots        , rng              )                         {
  const counts                         = {};
  if (shots === 0 || rows.length === 0) return counts;
  const cum = new Float64Array(rows.length);
  let acc = 0;
  for (let i = 0; i < rows.length; i++) {
    acc += rows[i].p;
    cum[i] = acc;
  }
  for (let s = 0; s < shots; s++) {
    const target = rng() * acc;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (target <= cum[mid]) hi = mid;
      else lo = mid + 1;
    }
    const bit = rows[lo].bitstring;
    counts[bit] = (counts[bit] ?? 0) + 1;
  }
  return counts;
}

function vonNeumann(rows           )         {
  let entropy = 0;
  for (const row of rows) {
    if (row.p > 0) entropy -= row.p * Math.log2(row.p);
  }
  return entropy;
}

export function assembleResult(state          , shots        , executionTimeMs        , rng               = Math.random)             {
  if (!Number.isInteger(shots) || shots < 0 || shots > 1_000_000) {
    throw new Error("shots must be an integer from 0 to 1000000");
  }
  const rows = probabilityRows(state);
  const counts = sampleCounts(rows, shots, rng);
  const probabilities                         = {};
  for (const row of rows.slice(0, PROB_LIST_CAP)) probabilities[row.bitstring] = row.p;
  const topStates             = rows.slice(0, TOP_STATE_CAP).map((row) => ({
    bitstring: row.bitstring,
    probability: row.p,
    count: counts[row.bitstring] ?? 0,
  }));
  return {
    nQubits: state.n,
    shots,
    counts,
    probabilities,
    probabilitiesTruncated: rows.length > PROB_LIST_CAP,
    topStates,
    vonNeumannEntropy: vonNeumann(rows),
    executionTimeMs: Math.round(executionTimeMs * 1000) / 1000,
    activeStates: rows.length,
    isSparse: state.kind === "sparse",
    hilbert: hilbertStr(state.n),
    ...displayScores(state.n),
  };
}

export function executeCircuit(nQubits        , gates               , shots        , rng               = Math.random)             {
  const started = performance.now();
  const state = evolve(nQubits, gates);
  return assembleResult(state, shots, performance.now() - started, rng);
}

export function bellGates()                {
  return [
    { name: "H", qubits: [0] },
    { name: "CX", qubits: [0, 1] },
  ];
}

export function chshGates()                {
  return [
    { name: "H", qubits: [0] },
    { name: "CX", qubits: [0, 1] },
    { name: "Ry", qubits: [0], theta: -Math.PI / 4 },
    { name: "Ry", qubits: [1], theta: Math.PI / 4 },
  ];
}

export function ghzGates(n        )                {
  if (!Number.isInteger(n) || n < 1) throw new Error("GHZ width must be a positive integer");
  const gates                = [{ name: "H", qubits: [0] }];
  for (let i = 0; i < n - 1; i++) gates.push({ name: "CX", qubits: [i, i + 1] });
  return gates;
}

/** Ry ((i+1)*0.7*π) / 2^1.5 */
export function qsamRy(i        )         {
  return ((i + 1) * 0.7 * Math.PI) / 2 ** 1.5;
}

/** Rz ((i+1)*0.5*π) / 4 */
export function qsamRz(i        )         {
  return ((i + 1) * 0.5 * Math.PI) / 4;
}

export function qsamGates(n        )                {
  if (!Number.isInteger(n) || n < 1) throw new Error("QSAM width must be a positive integer");
  const gates                = [];
  for (let i = 0; i < n; i++) {
    gates.push({ name: "Ry", qubits: [i], theta: qsamRy(i) });
    gates.push({ name: "Rz", qubits: [i], phi: qsamRz(i) });
  }
  for (let i = 0; i < n - 1; i++) gates.push({ name: "CX", qubits: [i, i + 1] });
  for (let i = 0; i < Math.min(n, 6); i++) gates.push({ name: "CACP", qubits: [i] });
  return gates;
}

const SUPREMACY_CYCLE = ["H", "T", "CX", "Ry", "S", "Rz", "CACP", "CPAR", "AQBB", "Z"]         ;

/**
 * Layered local circuit used by the Supremacy and Cryptanalysis templates.
 * Gate choice is `cycle[(q + layer) % cycle.length]`. Arrays expose `length`;
 * `cycle.size` is undefined and used to throw while these templates were built.
 */
export function makeSupremacy(nQubits        , depth        )                {
  if (!Number.isInteger(nQubits) || nQubits < 1) throw new Error("nQubits must be a positive integer");
  if (!Number.isInteger(depth) || depth < 1) throw new Error("depth must be a positive integer");
  const cycle = SUPREMACY_CYCLE;
  const gates                = [];
  for (let layer = 0; layer < depth; layer++) {
    for (let q = 0; q < nQubits; q++) {
      const name = cycle[(q + layer) % cycle.length];
      if (name === "CX") {
        if (nQubits < 2) gates.push({ name: "Z", qubits: [q] });
        else gates.push({ name: "CX", qubits: [q, (q + 1) % nQubits] });
      } else if (name === "Ry") {
        gates.push({ name: "Ry", qubits: [q], theta: ((q + 1) * (layer + 1) * Math.PI) / 7 });
      } else if (name === "Rz") {
        gates.push({ name: "Rz", qubits: [q], phi: ((q + 1) * (layer + 1) * Math.PI) / 5 });
      } else {
        gates.push({ name, qubits: [q] });
      }
    }
  }
  return gates;
}

/** Default bit string shared by the QAI2 page cell (`10110010`). */
export const DEFAULT_QSAM_BITS = "10110010";

/** Codex/QLink g_f from prompts.js. Not a fitted constant from this run. */
export const CODEX_G = 1.058;

/**
 * RTC: this repository has no real-time circuit protocol.
 * Searched for "rtc", "RTC", and "real-time circuit".
 * The QAI2 page's "runtime" is an Ollama/Colab tunnel, not a circuit scheduler.
 * kernel.js SCORE scores chat answers. Its ESCORT entry is a Modelife clock name.
 * escortSuppression and scoreFidelity below stay the prototype constants already in this file.
 */
export const RTC_PROTOCOL = null;

export function cleanBits(bits                    , fallback = DEFAULT_QSAM_BITS)         {
  const cleaned = String(bits ?? "").replace(/[^01]/g, "");
  return cleaned.length ? cleaned : fallback.replace(/[^01]/g, "") || "0";
}

/** g = 1/(w^2+0.1), w = (index+1)/nBits. engines.js qsam and kernel.js qsam12. */
export function qsamWeight(index        , nBits        )         {
  const w = (index + 1) / nBits;
  return 1 / (w * w + 0.1);
}

/** θ = bit·π/2 + g·π/8. */
export function qsamWeightedTheta(bit        , index        , nBits        )         {
  return (Math.PI / 2) * bit + (Math.PI / 8) * qsamWeight(index, nBits);
}

/** engines.js qsam: one Ry per bit. n is the bit length, including when it is not 12. */
export function qsamBitGates(bits        )                {
  const b = cleanBits(bits);
  const n = b.length;
  return [...b].map((ch, i) => ({
    name: "Ry",
    qubits: [i],
    theta: qsamWeightedTheta(ch === "1" ? 1 : 0, i, n),
  }));
}

/** kernel.js qsam12: twelve Ry gates, bits cycled, w = (i+1)/bitLength. */
export function qsamKernel12Gates(bits        )                {
  const b = cleanBits(bits);
  const n = b.length;
  const gates                = [];
  for (let i = 0; i < 12; i++) {
    const bit = b[i % n] === "1" ? 1 : 0;
    gates.push({ name: "Ry", qubits: [i], theta: qsamWeightedTheta(bit, i, n) });
  }
  return gates;
}

/** prompts.js Codex/QLink: θ = bit·π/2 + g·π/8, g default 1.058. */
export function codexGates(bits        , g = CODEX_G)                {
  const b = cleanBits(bits);
  return [...b].map((ch, i) => ({
    name: "Ry",
    qubits: [i],
    theta: (ch === "1" ? 1 : 0) * (Math.PI / 2) + g * (Math.PI / 8),
  }));
}

/** The three local unitaries already defined above, plus the CX ladder pattern. */
export function chamberLocalGates()                {
  return [
    { name: "H", qubits: [0] },
    { name: "CACP", qubits: [0] },
    { name: "CPAR", qubits: [1] },
    { name: "AQBB", qubits: [2] },
    { name: "CX", qubits: [0, 1] },
    { name: "CX", qubits: [1, 2] },
  ];
}

export function buildTemplate(id        , opts                                    )                  {
  const shots = opts?.shots;
  if (id === "qsam-kernel-12") {
    return {
      id,
      name: "QSAM kernel 12",
      nQubits: 12,
      shots: shots ?? 1024,
      gates: qsamKernel12Gates(opts?.bits ?? DEFAULT_QSAM_BITS),
      note: "kernel.js qsam12: θ = bit·π/2 + g·π/8, g = 1/(w²+0.1), w = (i+1)/n, n = bit length. Twelve Ry gates, bits cycled. Not the G-factor QSAM-12 template.",
      source: "kernel.js qsam12",
    };
  }
  if (id === "qsam-bits") {
    const gates = qsamBitGates(opts?.bits ?? DEFAULT_QSAM_BITS);
    return {
      id,
      name: "QSAM bits",
      nQubits: gates.length,
      shots: shots ?? 1024,
      gates,
      note: "engines.js qsam: one Ry per bit, same θ and g as kernel.js. Default bits 10110010 from the QAI2 page cell.",
      source: "engines.js qsam",
    };
  }
  if (id === "codex-8") {
    const gates = codexGates(opts?.bits ?? DEFAULT_QSAM_BITS);
    return {
      id,
      name: "Codex 8",
      nQubits: gates.length,
      shots: shots ?? 1024,
      gates,
      note: "prompts.js Codex/QLink: θ = bit·π/2 + 1.058·π/8. Ry only. Default bits 10110010. The qai2 page cell uses this g.",
      source: "prompts.js Codex/QLink",
    };
  }
  const found = circuitTemplates().find((template) => template.id === id);
  if (!found) throw new Error(`Unknown template ${id}`);
  if (shots == null) return found;
  return { ...found, shots, gates: found.gates.map((gate) => ({ ...gate, qubits: [...gate.qubits] })) };
}

export function templateCatalog()         
             
               
                  
                
                
               
                 
   {
  return circuitTemplates().map((template) => ({
    id: template.id,
    name: template.name,
    nQubits: template.nQubits,
    shots: template.shots,
    gates: template.gates.length,
    note: template.note,
    source: template.source || "quantum-calculator/src/engine.ts",
  }));
}

export function circuitTemplates()                    {
  return [
    {
      id: "bell",
      name: "Bell State",
      nQubits: 2,
      shots: 2048,
      gates: bellGates(),
      note: "H on qubit 0, then CX. Ideal probabilities are 1/2 on |00> and |11>. Entropy is 1 bit.",
    },
    {
      id: "chsh",
      name: "CHSH Test",
      nQubits: 2,
      shots: 2048,
      gates: chshGates(),
      note: "Bell pair plus one pair of local Ry settings. The chshS field below is a display constant, not the correlator of this run.",
    },
    {
      id: "ghz-4",
      name: "GHZ-4",
      nQubits: 4,
      shots: 2048,
      gates: ghzGates(4),
      note: "Same GHZ ladder as the wide templates, small enough for the dense engine. Ideal support is |0000> and |1111>.",
    },
    {
      id: "ghz-50",
      name: "GHZ-50",
      nQubits: 50,
      shots: 512,
      gates: ghzGates(50),
      note: "Sparse GHZ. Two computational-basis states, no 2^50 allocation.",
    },
    {
      id: "ghz-150",
      name: "GHZ-150",
      nQubits: 150,
      shots: 256,
      gates: ghzGates(150),
      note: "Sparse GHZ at 150 qubits. Active-state count stays at 2.",
    },
    {
      id: "ghz-250",
      name: "GHZ-250",
      nQubits: 250,
      shots: 128,
      gates: ghzGates(250),
      note: "Sparse GHZ at 250 qubits. Active-state count stays at 2.",
    },
    {
      id: "qsam-12",
      name: "QSAM-12",
      nQubits: 12,
      shots: 1024,
      gates: qsamGates(12),
      note: "Ry((i+1)·0.7π)/2^1.5, Rz((i+1)·0.5π)/4, a CX ladder, then CACP on the first 6 qubits. Dense engine.",
    },
    {
      id: "qsam-20",
      name: "QSAM-20",
      nQubits: 20,
      shots: 256,
      gates: qsamGates(20),
      note: "Same QSAM angles at 20 qubits. The product state fills about 2^20 sparse entries and can take a few seconds. It is not the Kotlin θ=π/n encoder.",
    },
    {
      id: "qsam-kernel-12",
      name: "QSAM kernel 12",
      nQubits: 12,
      shots: 1024,
      gates: qsamKernel12Gates(DEFAULT_QSAM_BITS),
      note: "kernel.js qsam12: θ = bit·π/2 + g·π/8, g = 1/(w²+0.1), w = (i+1)/n, n = bit length. Twelve Ry gates, bits cycled. Not the G-factor QSAM-12 template.",
      source: "kernel.js qsam12",
    },
    {
      id: "qsam-bits",
      name: "QSAM bits",
      nQubits: DEFAULT_QSAM_BITS.length,
      shots: 1024,
      gates: qsamBitGates(DEFAULT_QSAM_BITS),
      note: "engines.js qsam: one Ry per bit, same θ and g as kernel.js. Default bits 10110010 from the QAI2 page cell.",
      source: "engines.js qsam",
    },
    {
      id: "codex-8",
      name: "Codex 8",
      nQubits: DEFAULT_QSAM_BITS.length,
      shots: 1024,
      gates: codexGates(DEFAULT_QSAM_BITS),
      note: "prompts.js Codex/QLink: θ = bit·π/2 + 1.058·π/8. Ry only. Default bits 10110010. The qai2 page cell uses this g.",
      source: "prompts.js Codex/QLink",
    },
    {
      id: "chamber-locals",
      name: "Chamber locals",
      nQubits: 3,
      shots: 1024,
      gates: chamberLocalGates(),
      note: "CACP, CPAR, and AQBB as already defined in this engine, then a CX ladder. Not a new protocol.",
      source: "engine CACP / CPAR / AQBB",
    },
    {
      id: "supremacy-50",
      name: "Supremacy 50",
      nQubits: 50,
      shots: 128,
      gates: makeSupremacy(50, 4),
      note: "makeSupremacy(50, 4): a layered local gate list. Not a hardware supremacy experiment. Wide runs stop if the sparse map passes the cap.",
    },
    {
      id: "cryptanalysis-250",
      name: "Cryptanalysis 250",
      nQubits: 250,
      shots: 64,
      gates: makeSupremacy(250, 4),
      note: "Named template only. This is makeSupremacy(250, 4), the same layered gate list at 250 qubits. It does not attack secp256k1, Bitcoin, nonces, or any key.",
    },
  ];
}
