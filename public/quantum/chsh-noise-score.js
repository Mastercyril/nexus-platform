/**
 * CHSH Bell test, depolarizing and T1/T2 noise sweeps, SCORE mutual information,
 * and calibration-matrix readout-error mitigation for the Nexus Quantum Calculator.
 *
 * Dependency-free ES module. Every number here comes from a 2-qubit density-matrix
 * simulation that runs locally in the browser or in Node. Nothing in this file
 * contacts a quantum-hardware service.
 *
 * Conventions
 * - Basis order |00>, |01>, |10>, |11>, with the first qubit as Alice.
 * - Measurement observable sigma(theta) = cos(theta) Z + sin(theta) X.
 *   For |Phi+> = (|00> + |11>)/sqrt(2) this gives E(a,b) = cos(a - b).
 * - CHSH: S = |E(a,b) + E(a,b') + E(a',b) - E(a',b')| with the optimal settings
 *   a = 0, a' = pi/2, b = pi/4, b' = -pi/4, which reach 2*sqrt(2) on |Phi+>.
 *   (The algebraically equivalent form |E(a,b) - E(a,b') + E(a',b) + E(a',b')|
 *   reaches the same value when b and b' are swapped.)
 * - Local realism bound S <= 2; Tsirelson bound S <= 2*sqrt(2).
 */

export const SQRT2 = Math.SQRT2;
export const TSIRELSON = 2 * Math.SQRT2;
export const CLASSICAL_BOUND = 2;
/** Depolarizing probability where S(p) = 2*sqrt(2)*(1-p) meets S = 2. */
export const DEPOLARIZING_CROSSING = 1 - 1 / Math.SQRT2;
export const OPTIMAL_ANGLES = Object.freeze({ a: 0, ap: Math.PI / 2, b: Math.PI / 4, bp: -Math.PI / 4 });

// ───────────────────────── complex linear algebra ─────────────────────────

const c = (re, im = 0) => ({ re, im });
const cadd = (x, y) => c(x.re + y.re, x.im + y.im);
const csub = (x, y) => c(x.re - y.re, x.im - y.im);
const cmul = (x, y) => c(x.re * y.re - x.im * y.im, x.re * y.im + x.im * y.re);
const cconj = (x) => c(x.re, -x.im);
const cscale = (x, s) => c(x.re * s, x.im * s);
const cabs2 = (x) => x.re * x.re + x.im * x.im;

function zeros(n) {
  return Array.from({ length: n }, () => Array.from({ length: n }, () => c(0)));
}

function matmul(A, B) {
  const n = A.length;
  const out = zeros(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < n; k++) {
      const aik = A[i][k];
      if (aik.re === 0 && aik.im === 0) continue;
      for (let j = 0; j < n; j++) out[i][j] = cadd(out[i][j], cmul(aik, B[k][j]));
    }
  }
  return out;
}

function dagger(A) {
  const n = A.length;
  const out = zeros(n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out[j][i] = cconj(A[i][j]);
  return out;
}

function kron(A, B) {
  const na = A.length;
  const nb = B.length;
  const out = zeros(na * nb);
  for (let i = 0; i < na; i++)
    for (let j = 0; j < na; j++)
      for (let k = 0; k < nb; k++)
        for (let l = 0; l < nb; l++) out[i * nb + k][j * nb + l] = cmul(A[i][j], B[k][l]);
  return out;
}

function fromReal(M) {
  return M.map((row) => row.map((v) => c(v)));
}

const I2 = fromReal([[1, 0], [0, 1]]);
const Z = fromReal([[1, 0], [0, -1]]);
const X = fromReal([[0, 1], [1, 0]]);

/** sigma(theta) = cos(theta) Z + sin(theta) X. */
export function observable(theta) {
  const cs = Math.cos(theta);
  const sn = Math.sin(theta);
  return [
    [c(cs), c(sn)],
    [c(sn), c(-cs)],
  ];
}

/** Eigenvalues of a Hermitian matrix (cyclic Jacobi on the real embedding is overkill; use a small complex Jacobi). */
export function hermitianEigenvalues(H) {
  const n = H.length;
  const A = H.map((row) => row.map((v) => c(v.re, v.im)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += cabs2(A[p][q]);
    if (off < 1e-30) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = A[p][q];
        const r = Math.sqrt(cabs2(apq));
        if (r < 1e-300) continue;
        const phase = c(apq.re / r, apq.im / r); // e^{i alpha}
        const app = A[p][p].re;
        const aqq = A[q][q].re;
        const tau = (aqq - app) / (2 * r);
        const t = Math.sign(tau || 1) / (Math.abs(tau) + Math.sqrt(tau * tau + 1));
        const cs = 1 / Math.sqrt(t * t + 1);
        const sn = t * cs;
        // Rotation G: columns act as [c, s e^{-ia}; -s e^{ia}, c] (real Jacobi with phase).
        const G = [
          [c(cs), cscale(cconj(phase), sn)],
          [cscale(phase, -sn), c(cs)],
        ];
        const Gd = dagger(G);
        // Apply to rows/cols p,q: A <- Gd_full A G_full. Do it on the 2-index subspace.
        const idx = [p, q];
        // Right-multiply columns p,q by G.
        for (let i = 0; i < n; i++) {
          const aip = A[i][p];
          const aiq = A[i][q];
          A[i][p] = cadd(cmul(aip, G[0][0]), cmul(aiq, G[1][0]));
          A[i][q] = cadd(cmul(aip, G[0][1]), cmul(aiq, G[1][1]));
        }
        // Left-multiply rows p,q by G^dagger.
        for (let j = 0; j < n; j++) {
          const apj = A[p][j];
          const aqj = A[q][j];
          A[p][j] = cadd(cmul(Gd[0][0], apj), cmul(Gd[0][1], aqj));
          A[q][j] = cadd(cmul(Gd[1][0], apj), cmul(Gd[1][1], aqj));
        }
        void idx;
      }
    }
  }
  return A.map((row, i) => row[i].re).sort((x, y) => y - x);
}

/** von Neumann entropy in bits. Eigenvalues are clipped at 0 to absorb round-off. */
export function vonNeumannEntropy(rho) {
  let s = 0;
  for (const l of hermitianEigenvalues(rho)) {
    const p = Math.max(0, l);
    if (p > 1e-15) s -= p * Math.log2(p);
  }
  return s;
}

// ───────────────────────── states and channels ─────────────────────────

/** Density matrix of a pure state given as 4 amplitudes [c00, c01, c10, c11]. */
export function pureState(amps) {
  const v = amps.map((a) => (typeof a === "number" ? c(a) : c(a.re, a.im)));
  const norm = Math.sqrt(v.reduce((s, a) => s + cabs2(a), 0));
  const u = v.map((a) => cscale(a, 1 / norm));
  const rho = zeros(4);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) rho[i][j] = cmul(u[i], cconj(u[j]));
  return rho;
}

export const bellPhiPlus = () => pureState([Math.SQRT1_2, 0, 0, Math.SQRT1_2]);

/** Single-qubit pure state from real amplitudes alpha|0> + beta|1>. */
export function qubitState(alpha, beta) {
  const n = Math.hypot(alpha, beta) || 1;
  const a = alpha / n;
  const b = beta / n;
  return fromReal([[a * a, a * b], [a * b, b * b]]);
}

/** Product state rhoA ⊗ rhoB. */
export function productState(rhoA, rhoB) {
  return kron(rhoA, rhoB);
}

/** Two-qubit depolarizing channel: rho -> (1-p) rho + p I/4. */
export function depolarize(rho, p) {
  const q = Math.min(1, Math.max(0, p));
  const out = zeros(4);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) out[i][j] = cscale(rho[i][j], 1 - q);
  for (let i = 0; i < 4; i++) out[i][i] = cadd(out[i][i], c(q / 4));
  return out;
}

function applySingleQubitKraus(rho, kraus, qubit) {
  const out = zeros(4);
  for (const K of kraus) {
    const full = qubit === 0 ? kron(K, I2) : kron(I2, K);
    const term = matmul(matmul(full, rho), dagger(full));
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) out[i][j] = cadd(out[i][j], term[i][j]);
  }
  return out;
}

/** Amplitude-damping Kraus operators with decay probability gamma = 1 - exp(-t/T1). */
export function amplitudeDampingKraus(gamma) {
  const g = Math.min(1, Math.max(0, gamma));
  return [fromReal([[1, 0], [0, Math.sqrt(1 - g)]]), fromReal([[0, Math.sqrt(g)], [0, 0]])];
}

/**
 * Phase-damping Kraus operators with lambda = 1 - exp(-t/Tphi).
 * Off-diagonal coherence is multiplied by sqrt(1 - lambda).
 */
export function phaseDampingKraus(lambda) {
  const l = Math.min(1, Math.max(0, lambda));
  return [fromReal([[1, 0], [0, Math.sqrt(1 - l)]]), fromReal([[0, 0], [0, Math.sqrt(l)]])];
}

/**
 * Convert a time t and relaxation times T1, T2 into channel probabilities.
 * 1/T2 = 1/(2 T1) + 1/Tphi, so the pure-dephasing rate is 1/Tphi = 1/T2 - 1/(2 T1).
 * Coherence decays as exp(-t/T2) overall: sqrt(1-gamma) * sqrt(1-lambda) = exp(-t/T2).
 */
export function dampingProbabilities(t, t1, t2) {
  const time = Math.max(0, t);
  const gamma = t1 > 0 && Number.isFinite(t1) ? 1 - Math.exp(-time / t1) : 0;
  let coherence = t2 > 0 && Number.isFinite(t2) ? Math.exp(-time / t2) : 1;
  const t1Part = Math.sqrt(1 - gamma);
  if (coherence > t1Part) coherence = t1Part; // enforce T2 <= 2 T1
  const lambda = t1Part > 0 ? 1 - (coherence / t1Part) ** 2 : 0;
  return { gamma, lambda: Math.min(1, Math.max(0, lambda)) };
}

/** Apply amplitude damping then phase damping, with the same parameters on both qubits. */
export function applyT1T2(rho, t, t1, t2) {
  const { gamma, lambda } = dampingProbabilities(t, t1, t2);
  let out = rho;
  if (gamma > 0) {
    out = applySingleQubitKraus(out, amplitudeDampingKraus(gamma), 0);
    out = applySingleQubitKraus(out, amplitudeDampingKraus(gamma), 1);
  }
  if (lambda > 0) {
    out = applySingleQubitKraus(out, phaseDampingKraus(lambda), 0);
    out = applySingleQubitKraus(out, phaseDampingKraus(lambda), 1);
  }
  return out;
}

// ───────────────────────── CHSH ─────────────────────────

/** E(a,b) = Tr(rho (sigma(a) ⊗ sigma(b))). */
export function correlator(rho, a, b) {
  const M = kron(observable(a), observable(b));
  let re = 0;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) re += cmul(rho[i][j], M[j][i]).re;
  return re;
}

/** Exact CHSH value from the density matrix. */
export function chshExact(rho, angles = OPTIMAL_ANGLES) {
  const { a, ap, b, bp } = angles;
  const Eab = correlator(rho, a, b);
  const Eabp = correlator(rho, a, bp);
  const Eapb = correlator(rho, ap, b);
  const Eapbp = correlator(rho, ap, bp);
  const S = Math.abs(Eab + Eabp + Eapb - Eapbp);
  return { S, correlators: { Eab, Eabp, Eapb, Eapbp }, angles: { ...angles } };
}

/** Seeded PRNG (mulberry32). */
export function mulberry32(seed) {
  let s = (Number(seed) >>> 0) || 1;
  return function next() {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Outcome probabilities [P00, P01, P10, P11] for Z-basis readout after rotating
 * each qubit so that sigma(theta) is measured: probabilities of the ±1 outcomes.
 * Bit 0 means outcome +1, bit 1 means outcome -1.
 */
export function outcomeProbabilities(rho, a, b) {
  // Rotate: U(theta) maps the sigma(theta) eigenbasis to Z. U = eigenvectors arranged.
  // sigma(theta) = R_y(-theta) Z R_y(theta)... build projectors directly instead.
  const proj = (theta, sign) => {
    const S = observable(theta);
    return [
      [c((sign === 1 ? 1 : 1) * 0.5 + (sign * S[0][0].re) / 2), cscale(S[0][1], sign / 2)],
      [cscale(S[1][0], sign / 2), c(0.5 + (sign * S[1][1].re) / 2)],
    ];
  };
  const probs = [];
  for (const sa of [1, -1]) {
    for (const sb of [1, -1]) {
      const P = kron(proj(a, sa), proj(b, sb));
      let re = 0;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) re += cmul(rho[i][j], P[j][i]).re;
      probs.push(Math.max(0, re));
    }
  }
  const tot = probs.reduce((s, v) => s + v, 0) || 1;
  return probs.map((v) => v / tot);
}

export function expectationFromProbs(probs) {
  return probs[0] - probs[1] - probs[2] + probs[3];
}

function sampleCounts(probs, shots, rng) {
  const counts = [0, 0, 0, 0];
  const cum = [];
  let acc = 0;
  for (const p of probs) cum.push((acc += p));
  for (let s = 0; s < shots; s++) {
    const r = rng();
    let k = 0;
    while (k < 3 && r > cum[k]) k++;
    counts[k]++;
  }
  return counts;
}

// ───────────────────────── readout error ─────────────────────────

/**
 * Single-qubit assignment matrix A[measured][prepared]:
 *   A = [[1 - p01, p10], [p01, 1 - p10]]
 * p01 = P(read 1 | prepared 0), p10 = P(read 0 | prepared 1).
 */
export function assignmentMatrix1Q(p01, p10) {
  return [
    [1 - p01, p10],
    [p01, 1 - p10],
  ];
}

/** Two-qubit assignment matrix M = A0 ⊗ A1 (independent readout errors). */
export function assignmentMatrix2Q(p01, p10, p01b = p01, p10b = p10) {
  const A = assignmentMatrix1Q(p01, p10);
  const B = assignmentMatrix1Q(p01b, p10b);
  const M = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++)
      for (let k = 0; k < 2; k++)
        for (let l = 0; l < 2; l++) M[i * 2 + k][j * 2 + l] = A[i][j] * B[k][l];
  return M;
}

function realMatVec(M, v) {
  return M.map((row) => row.reduce((s, m, j) => s + m * v[j], 0));
}

/** Solve M x = b by Gauss-Jordan elimination with partial pivoting. */
export function solveLinear(M, b) {
  const n = b.length;
  const A = M.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    if (Math.abs(A[piv][col]) < 1e-14) throw new Error("Assignment matrix is singular");
    [A[col], A[piv]] = [A[piv], A[col]];
    const d = A[col][col];
    for (let j = col; j <= n; j++) A[col][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col];
      if (f === 0) continue;
      for (let j = col; j <= n; j++) A[r][j] -= f * A[col][j];
    }
  }
  return A.map((row) => row[n]);
}

/** Clip negative values and renormalize; repeat the projection onto the simplex. */
export function clipAndRenormalize(v) {
  let x = v.map((a) => Math.max(0, a));
  let s = x.reduce((a, b) => a + b, 0);
  if (s <= 0) return v.map(() => 1 / v.length);
  x = x.map((a) => a / s);
  return x;
}

/** Invert the assignment matrix on observed counts/probabilities and clip + renormalize. */
export function mitigateReadout(observed, M) {
  const tot = observed.reduce((a, b) => a + b, 0) || 1;
  const probs = observed.map((v) => v / tot);
  const raw = solveLinear(M, probs);
  return { probabilities: clipAndRenormalize(raw), unclipped: raw };
}

// ───────────────────────── SCORE mutual information ─────────────────────────

function partialTraceB(rho) {
  // Keep Alice (first qubit).
  const out = zeros(2);
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++)
      out[i][j] = cadd(rho[i * 2][j * 2], rho[i * 2 + 1][j * 2 + 1]);
  return out;
}

function partialTraceA(rho) {
  const out = zeros(2);
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++)
      out[i][j] = cadd(rho[i][j], rho[2 + i][2 + j]);
  return out;
}

/** SCORE diagnostic: quantum mutual information I(A:B) = S(rhoA) + S(rhoB) - S(rhoAB), in bits. */
export function mutualInformation(rho) {
  const sA = vonNeumannEntropy(partialTraceA(rho));
  const sB = vonNeumannEntropy(partialTraceB(rho));
  const sAB = vonNeumannEntropy(rho);
  return { mutualInformation: Math.max(0, sA + sB - sAB), entropyA: sA, entropyB: sB, entropyAB: sAB };
}

// ───────────────────────── full runs ─────────────────────────

/**
 * Run the 4-angle CHSH test on a state.
 * options: { shots = 4096, seed = 13, readout = { p01, p10 } | null, angles }
 * Returns exact S, shot-sampled S, and (when readout is set) raw and mitigated S.
 */
export function runChsh(rho, options = {}) {
  const shots = Math.max(1, Math.floor(options.shots ?? 4096));
  const seed = options.seed ?? 13;
  const angles = options.angles ?? OPTIMAL_ANGLES;
  const exact = chshExact(rho, angles);
  const rng = mulberry32(seed);
  const settings = [
    ["ab", angles.a, angles.b],
    ["abp", angles.a, angles.bp],
    ["apb", angles.ap, angles.b],
    ["apbp", angles.ap, angles.bp],
  ];
  const M = options.readout ? assignmentMatrix2Q(options.readout.p01 ?? 0, options.readout.p10 ?? 0) : null;
  const sampled = {};
  const rawObs = {};
  const mitigated = {};
  const counts = {};
  for (const [key, x, y] of settings) {
    const ideal = outcomeProbabilities(rho, x, y);
    const observedProbs = M ? realMatVec(M, ideal) : ideal;
    const cts = sampleCounts(observedProbs, shots, rng);
    counts[key] = { "00": cts[0], "01": cts[1], "10": cts[2], "11": cts[3] };
    const pObs = cts.map((v) => v / shots);
    const eObs = expectationFromProbs(pObs);
    if (M) {
      rawObs[key] = eObs;
      mitigated[key] = expectationFromProbs(mitigateReadout(cts, M).probabilities);
    } else {
      sampled[key] = eObs;
    }
  }
  const combine = (E) => Math.abs(E.ab + E.abp + E.apb - E.apbp);
  const result = {
    exactS: exact.S,
    correlators: exact.correlators,
    angles: { ...angles },
    shots,
    seed,
    counts,
    violatesClassicalBound: exact.S > CLASSICAL_BOUND + 1e-12,
    simulation: "local density-matrix simulation",
  };
  if (M) {
    result.readout = { ...options.readout };
    result.rawS = combine(rawObs);
    result.mitigatedS = combine(mitigated);
    result.sampledS = result.rawS;
    result.assignmentMatrix = M;
  } else {
    result.sampledS = combine(sampled);
  }
  return result;
}

/** Noise sweep of the Bell state under depolarizing and/or T1/T2 damping. */
export function noiseSweep(options = {}) {
  const steps = Math.max(2, Math.floor(options.steps ?? 26));
  const pMax = options.pMax ?? 0.5;
  const t1 = options.t1 ?? 100;
  const t2 = options.t2 ?? 80;
  const tMax = options.tMax ?? t1;
  const depolarizing = [];
  const damping = [];
  for (let i = 0; i < steps; i++) {
    const p = (pMax * i) / (steps - 1);
    const rho = depolarize(bellPhiPlus(), p);
    depolarizing.push({ p, S: chshExact(rho).S, mutualInformation: mutualInformation(rho).mutualInformation });
  }
  for (let i = 0; i < steps; i++) {
    const t = (tMax * i) / (steps - 1);
    const rho = applyT1T2(bellPhiPlus(), t, t1, t2);
    damping.push({ t, S: chshExact(rho).S, mutualInformation: mutualInformation(rho).mutualInformation });
  }
  return { depolarizing, damping, crossing: DEPOLARIZING_CROSSING, t1, t2 };
}

/**
 * CHSH for a Universal Codex encoded result.
 * - gravFactor = 0: computational-basis product state, S <= 2.
 * - gravFactor > 0: the Codex maps bit 1 to |Phi+>, so the real Bell correlator runs.
 *   Otherwise the encoded qubits are a product state and S <= 2.
 */
export function chshForEncoded(encoded) {
  const qbits = Array.isArray(encoded?.qbits) ? encoded.qbits : [];
  const grav = Number(encoded?.gravFactor ?? 0);
  const bell = grav > 0 && qbits.some((q) => q && (q.label === "entangled" || q.bit === 1));
  if (bell) {
    const r = chshExact(bellPhiPlus());
    return { chshS: r.S, chshMode: "bell-pair", chshNote: "4-angle CHSH correlator on |Phi+>, local simulation" };
  }
  const pick = (i) => {
    const q = qbits[i] ?? qbits[0];
    if (!q || !Number.isFinite(q.alpha) || !Number.isFinite(q.beta)) return qubitState(1, 0);
    return qubitState(q.alpha, q.beta);
  };
  const rho = productState(pick(0), pick(qbits.length > 1 ? 1 : 0));
  const r = chshExact(rho);
  return {
    chshS: Math.min(r.S, CLASSICAL_BOUND + 1e-12),
    chshMode: "product",
    chshNote: "4-angle CHSH correlator on the encoded product state, local simulation (S <= 2)",
  };
}
