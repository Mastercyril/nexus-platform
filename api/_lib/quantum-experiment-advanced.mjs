/**
 * Advanced hardware experiment. One job, thirteen circuits:
 *   0     QSAM message, scaled encoding
 *   1-4   Mermin test on three entangled qubits: XXX, XYY, YXY, YYX
 *   5-6   twelve-qubit GHZ state, measured in Z and in X
 *   7-12  teleportation of six different states, corrected with the two measured bits
 * Pass rules are fixed here, before any data exists.
 */
import { chooseChain, chooseData, cx, h, program, qsamCircuit, parity, r4, readSamples, ry, rz, scoreGhz, scoreQsam } from "./quantum-experiment.mjs";

const PI = Math.PI;
export const ADVANCED_TAG = "nexus-exp-v2";
const LONG = 12;
const MERMIN = ["XXX", "XYY", "YXY", "YYX"];
/** name, preparation, axis, expected bit */
const STATES = [
  ["0", () => [], "Z", 0],
  ["1", (q) => ry(PI, q), "Z", 1],
  ["+", (q) => ry(PI / 2, q), "X", 0],
  ["-", (q) => ry(-PI / 2, q), "X", 1],
  ["+i", (q) => [...h(q), rz(PI / 2, q)], "Y", 0],
  ["-i", (q) => [...h(q), rz(-PI / 2, q)], "Y", 1],
];
const toZ = (axis, q) => (axis === "Z" ? [] : axis === "X" ? h(q) : [rz(-PI / 2, q), ...h(q)]);

/** Grow the GHZ state from the middle of the line, which halves the depth. */
function ghzOps(line) {
  const mid = Math.floor((line.length - 1) / 2);
  const ops = [...h(line[mid])];
  for (let d = 0; d < line.length; d++) {
    if (mid + d + 1 < line.length) ops.push(...cx(line[mid + d], line[mid + d + 1]));
    if (mid - d - 1 >= 0) ops.push(...cx(line[mid - d], line[mid - d - 1]));
  }
  return ops;
}

export function chooseAdvanced(configuration, properties, n) {
  return {
    line: chooseChain(configuration, properties, LONG),
    trio: chooseChain(configuration, properties, 3),
    dataQubits: chooseData(configuration, properties, n),
  };
}

export function buildAdvanced({ bits, line, trio, dataQubits }) {
  const [a, b, c] = trio;
  const ghz = ghzOps(line);
  return [
    qsamCircuit(bits, dataQubits, true),
    ...MERMIN.map((axes) => program([...ghzOps(trio), ...trio.flatMap((q, i) => toZ(axes[i], q))], trio)),
    program(ghz, line),
    program([...ghz, ...line.flatMap(h)], line),
    ...STATES.map(([, prep, axis]) =>
      program([...prep(a), ...h(b), ...cx(b, c), ...cx(a, b), ...h(a), ...toZ(axis, c)], trio),
    ),
  ];
}

export function scoreAdvanced(results, sent) {
  const samples = readSamples(results, 13);
  const e = samples.slice(1, 5).map((s) => parity(s, 3));
  const M = e[0].mean - e[1].mean - e[2].mean - e[3].mean;
  const Mse = Math.sqrt(e.reduce((k, x) => k + x.se ** 2, 0));

  const states = STATES.map(([name, , axis, want], k) => {
    const s = samples[7 + k];
    let good = 0;
    for (const v of s) {
      const [m0, m1, out] = [v & 1n, (v >> 1n) & 1n, (v >> 2n) & 1n].map(Number);
      const flip = (axis !== "Z" ? m0 : 0) ^ (axis !== "X" ? m1 : 0);
      if ((out ^ flip) === want) good++;
    }
    const f = good / s.length;
    return { state: name, fidelity: f, se: Math.sqrt((f * (1 - f)) / s.length) };
  });
  const F = states.reduce((k, x) => k + x.fidelity, 0) / states.length;
  const Fse = Math.sqrt(states.reduce((k, x) => k + x.se ** 2, 0)) / states.length;

  return {
    execution: "real hardware",
    experiment: "advanced",
    shots_per_circuit: samples[0].length,
    sent_bits: sent,
    qsam_scaled: scoreQsam(samples[0], sent, true),
    mermin: {
      M: r4(M),
      standard_error: r4(Mse),
      classical_limit: 2,
      quantum_limit: 4,
      correlations: Object.fromEntries(MERMIN.map((k, i) => [k, r4(e[i].mean)])),
      pass: M - 3 * Mse > 2,
    },
    ghz: scoreGhz(samples[5], samples[6], LONG),
    teleportation: {
      average_fidelity: r4(F),
      standard_error: r4(Fse),
      classical_limit: r4(2 / 3),
      by_state: Object.fromEntries(states.map((s) => [s.state, r4(s.fidelity)])),
      pass: F - 3 * Fse > 2 / 3,
    },
    pass_rules: {
      qsam: "0 bit errors",
      mermin: "M above 2 by more than 3 standard errors",
      ghz: "fidelity lower bound above 0.5 by more than 3 standard errors",
      teleportation: "average fidelity above 2/3 by more than 3 standard errors",
    },
    limits: [
      "Raw counts, no error mitigation",
      "Mermin test here is not loophole-free",
      "Teleportation spans neighbouring qubits on one chip, needs two ordinary bits per run, and applies the correction in software",
      "No speedup over classical computing is tested",
    ],
  };
}
