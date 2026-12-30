/**
 * Caffeine light-absorption experiment. One job, 37 circuits on two connected qubits plus one QSAM label:
 *   0       QSAM message, scaled encoding
 *   1-24    energy curve: six trial angles, each measured in ZZ, XX, ZX, XZ
 *   25-28   triplet excited state, same four settings
 *   29-32   singlet excited state, same four settings
 *   33-36   readout check: 00, 10, 01, 11
 * Qubit a holds the spin-up electron and b the spin-down one: 0 = highest filled orbital, 1 = lowest empty orbital.
 *
 * The coefficients come from an ordinary computer: PubChem CID 2519 geometry, RHF/6-31G* with density fitting,
 * then the two frontier orbitals (CASCI 2,2) in PySCF 2.15.1. All 102 electrons are in the total; two are on the chip.
 * Pass rules are fixed here, before any data exists.
 */
import { chooseChain, chooseData, cx, program, qsamCircuit, r4, readSamples, ry, scoreQsam } from "./quantum-experiment.mjs";

const PI = Math.PI;
export const CAFFEINE_TAG = "nexus-exp-v3-caffeine";
const EV = 27.211386;
const NM = 1239.841984;
const CORE = -675.4084264907449;
const TERMS = {
  II: -0.6842377643527627, ZI: -0.12055497777678531, IZ: -0.12055497777678531, ZZ: 0.01293532633211486,
  XX: 0.04560738282540538, XI: 0.00505024391991565, IX: 0.00505024391991565, ZX: -0.005050100275354973, XZ: -0.005050100275354973,
};
const SETTINGS = ["ZZ", "XX", "ZX", "XZ"];
/** Which terms each setting supplies. */
const READS = { ZZ: ["ZZ", "ZI", "IZ"], XX: ["XX", "XI", "IX"], ZX: ["ZX"], XZ: ["XZ"] };
const ANGLES = Array.from({ length: 6 }, (_, k) => (k * PI) / 3);
const LAB_NM = 273;
/** Exact lowest energy of the same two-orbital model. */
export const MODEL = { ground: -676.3251211441966, hartree_fock: -676.3208388843195, triplet_ev: 4.7324, singlet_ev: 7.1904 };
const TOLERANCE_EV = 0.2;
const CHEMICAL = 0.0016;
const CIRCUITS = 37;

export function chooseCaffeine(configuration, properties, n) {
  return { pair: chooseChain(configuration, properties, 2), dataQubits: chooseData(configuration, properties, n) };
}

export function buildCaffeine({ bits, pair, dataQubits }) {
  const [a, b] = pair;
  const inBasis = (ops, s) =>
    program([...ops, ...(s[0] === "X" ? ry(-PI / 2, a) : []), ...(s[1] === "X" ? ry(-PI / 2, b) : [])], pair);
  // ry then cx gives cos(t/2)|00> + sin(t/2)|11>: both electrons low, mixed with both high.
  const curve = ANGLES.map((t) => [...ry(t, a), ...cx(a, b)]);
  // Same circuit with b flipped first: (|01> - |10>)/sqrt2 is the triplet, plus sign the singlet.
  const triplet = [...ry(-PI / 2, a), ...ry(PI, b), ...cx(a, b)];
  const singlet = [...ry(PI / 2, a), ...ry(PI, b), ...cx(a, b)];
  return [
    qsamCircuit(bits, dataQubits, true),
    ...[...curve, triplet, singlet].flatMap((ops) => SETTINGS.map((s) => inBasis(ops, s))),
    ...[0, 1, 2, 3].map((v) => program([...(v & 1 ? ry(PI, a) : []), ...(v & 2 ? ry(PI, b) : [])], pair)),
  ];
}

const tally = (s) => s.reduce((c, v) => (c[Number(v & 3n)]++, c), [0, 0, 0, 0]).map((x) => x / s.length);

function solve(A, y) {
  const M = A.map((row, i) => [...row, y[i]]);
  const n = y.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
    [M[i], M[p]] = [M[p], M[i]];
    if (Math.abs(M[i][i]) < 1e-9) throw new Error("Readout check is unusable");
    for (let j = 0; j < n; j++) if (j !== i) {
      const f = M[j][i] / M[i][i];
      for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Energies from outcome frequencies. */
function analyse(freq, corrected) {
  const check = freq.slice(32);
  const A = [0, 1, 2, 3].map((r) => check.map((c) => c[r]));
  const fix = (p) => (corrected ? solve(A, p) : p);
  const sign = (term, v) => (term[0] === "I" || !(v & 1) ? 1 : -1) * (term[1] === "I" || !(v & 2) ? 1 : -1);
  const states = Array.from({ length: 8 }, (_, k) => {
    const mean = {};
    SETTINGS.forEach((s, j) => {
      const p = fix(freq[4 * k + j]);
      for (const t of READS[s]) mean[t] = p.reduce((sum, x, v) => sum + x * sign(t, v), 0);
    });
    return { mean, energy: CORE + TERMS.II + Object.entries(mean).reduce((e, [t, m]) => e + TERMS[t] * m, 0) };
  });
  // On this circuit the energy is exactly A + B cos t + C sin t, so six points fix the curve and its minimum.
  const E = states.slice(0, 6).map((s) => s.energy);
  const mid = E.reduce((x, y) => x + y, 0) / 6;
  const B = E.reduce((x, y, k) => x + y * Math.cos(ANGLES[k]), 0) / 3;
  const C = E.reduce((x, y, k) => x + y * Math.sin(ANGLES[k]), 0) / 3;
  const ground = mid - Math.hypot(B, C);
  const bell = (m, s) => (s * m.XX - m.ZZ) / 2;
  return {
    curve: E,
    fit: [mid, B, C],
    angle: Math.atan2(-C, -B),
    ground,
    triplet: (states[6].energy - ground) * EV,
    singlet: (states[7].energy - ground) * EV,
    triplet_link: bell(states[6].mean, -1),
    singlet_link: bell(states[7].mean, 1),
  };
}

/** Repeatable random numbers, so the same counts always give the same error bars. */
function gaussian(seed) {
  let a = seed;
  const u = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * PI * u());
}

export function scoreCaffeine(results, sent) {
  const samples = readSamples(results, CIRCUITS);
  const shots = samples[1].length;
  const freq = samples.slice(1).map(tally);
  const main = analyse(freq, true);
  const raw = analyse(freq, false);

  // Error bars: redraw every count, readout check included, 400 times.
  const g = gaussian(13);
  const keys = ["ground", "triplet", "singlet", "triplet_link", "singlet_link"];
  const draws = Array.from({ length: 400 }, () => {
    const again = freq.map((p) => {
      const x = p.map((v) => Math.max(0, v + g() * Math.sqrt(Math.max(v, 1 / shots) / shots)));
      const total = x.reduce((s, v) => s + v, 0);
      return x.map((v) => v / total);
    });
    return analyse(again, true);
  });
  const spread = (f) => {
    const x = draws.map(f);
    const m = x.reduce((s, v) => s + v, 0) / x.length;
    return Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1));
  };
  const se = Object.fromEntries(keys.map((k) => [k, spread((d) => d[k])]));
  const split = main.singlet - main.triplet;
  const splitSe = spread((d) => d.singlet - d.triplet);

  const gap = (k) => ({
    measured_ev: r4(main[k]),
    standard_error: r4(se[k]),
    without_readout_correction_ev: r4(raw[k]),
    exact_model_ev: MODEL[`${k}_ev`],
    wavelength_nm: r4(NM / main[k]),
    pass: Math.abs(main[k] - MODEL[`${k}_ev`]) <= TOLERANCE_EV,
  });
  const link = Math.min(main.triplet_link - 3 * se.triplet_link, main.singlet_link - 3 * se.singlet_link);
  const miss = main.ground - MODEL.ground;
  return {
    execution: "real hardware",
    experiment: "caffeine",
    question: "How much energy does caffeine need to absorb light?",
    molecule: "Caffeine, C8H10N4O2, PubChem CID 2519",
    shots_per_circuit: shots,
    sent_bits: sent,
    qsam_scaled: scoreQsam(samples[0], sent, true),
    energy_curve: {
      angles: ANGLES.map(r4),
      hartree: main.curve.map((x) => Number(x.toFixed(5))),
      fit: main.fit.map((x) => Number(x.toFixed(6))),
      best_angle: r4(main.angle),
    },
    ground_state: {
      measured_hartree: Number(main.ground.toFixed(5)),
      standard_error: Number(se.ground.toFixed(5)),
      exact_model_hartree: Number(MODEL.ground.toFixed(5)),
      starting_point_hartree: Number(MODEL.hartree_fock.toFixed(5)),
      difference_hartree: Number(miss.toFixed(5)),
      within_chemical_accuracy: Math.abs(miss) + 2 * se.ground <= CHEMICAL,
    },
    triplet: gap("triplet"),
    singlet: gap("singlet"),
    splitting: { measured_ev: r4(split), standard_error: r4(splitSe), pass: split - 3 * splitSe > 0 },
    entanglement: {
      triplet_fidelity_at_least: r4(main.triplet_link),
      singlet_fidelity_at_least: r4(main.singlet_link),
      standard_error: r4(Math.max(se.triplet_link, se.singlet_link)),
      pass: link > 0.5,
    },
    laboratory: {
      absorption_nm: LAB_NM,
      absorption_ev: r4(NM / LAB_NM),
      note: "The two-orbital model puts the light-absorbing state too high. That gap is a limit of the small model, not of the chip.",
    },
    pass_rules: {
      qsam: "0 bit errors",
      triplet: "within 0.2 eV of the exact model answer",
      singlet: "within 0.2 eV of the exact model answer",
      splitting: "singlet above triplet by more than 3 standard errors",
      entanglement: "both excited states above 0.5 fidelity by more than 3 standard errors",
    },
    limits: [
      "Two of caffeine's 102 electrons are on the quantum chip; an ordinary computer supplies the rest",
      "An ordinary computer solves this model exactly, so no quantum speedup is shown",
      "Results use a readout correction measured in the same job; uncorrected values are listed beside them",
      "Nothing about drug effect, dose or binding is tested",
    ],
  };
}
