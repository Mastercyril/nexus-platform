import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bellPhiPlus,
  qubitState,
  productState,
  depolarize,
  applyT1T2,
  chshExact,
  runChsh,
  noiseSweep,
  mutualInformation,
  vonNeumannEntropy,
  assignmentMatrix2Q,
  mitigateReadout,
  chshForEncoded,
  DEPOLARIZING_CROSSING,
} from "../public/quantum/chsh-noise-score.js";

const here = dirname(fileURLToPath(import.meta.url));
const quantumDir = join(here, "..", "public", "quantum");

test("ideal Bell state: S = 2.828427 and I(A:B) = 2.0000 bits", () => {
  const rho = bellPhiPlus();
  const { S, correlators } = chshExact(rho);
  assert.ok(Math.abs(S - 2.828427) < 1e-5, "S=" + S);
  const mi = mutualInformation(rho);
  assert.ok(Math.abs(mi.mutualInformation - 2) < 5e-5, "I=" + mi.mutualInformation);
  assert.ok(Math.abs(mi.entropyAB) < 1e-9);
  const run = runChsh(rho, { shots: 4096, seed: 13 });
  assert.equal(run.shots, 4096);
  assert.ok(Math.abs(run.sampledS - S) < 0.1, "sampled=" + run.sampledS);
  const again = runChsh(rho, { shots: 4096, seed: 13 });
  assert.equal(again.sampledS, run.sampledS, "seeded sampling is deterministic");
  assert.ok(Math.abs(correlators.Eab - Math.SQRT1_2) < 1e-12);
  console.log("ideal Bell: S =", S.toFixed(6), " sampled(4096) =", run.sampledS.toFixed(6), " I(A:B) =", mi.mutualInformation.toFixed(4));
});

test("product states never exceed the classical bound S = 2", () => {
  const states = [
    productState(qubitState(1, 0), qubitState(1, 0)),
    productState(qubitState(Math.SQRT1_2, Math.SQRT1_2), qubitState(Math.SQRT1_2, Math.SQRT1_2)),
    productState(qubitState(0.9808, 0.1951), qubitState(-0.1951, 0.9808)),
  ];
  for (const rho of states) {
    const { S } = chshExact(rho);
    assert.ok(S <= 2 + 1e-9, "product S=" + S);
    assert.ok(Math.abs(mutualInformation(rho).mutualInformation) < 1e-9);
  }
});

test("depolarizing sweep: S(p) = 2*sqrt(2)*(1-p), S(0.2929) = 2, S(0.5) = 1.4142", () => {
  const bell = bellPhiPlus();
  assert.ok(Math.abs(DEPOLARIZING_CROSSING - 0.2928932188) < 1e-9);
  const sCross = chshExact(depolarize(bell, DEPOLARIZING_CROSSING)).S;
  const sHalf = chshExact(depolarize(bell, 0.5)).S;
  assert.ok(Math.abs(sCross - 2) < 1e-5, "S(cross)=" + sCross);
  assert.ok(Math.abs(sHalf - 1.4142) < 1e-4, "S(0.5)=" + sHalf);
  let prevS = Infinity;
  let prevI = Infinity;
  for (let p = 0; p <= 0.5 + 1e-12; p += 0.025) {
    const rho = depolarize(bell, p);
    const S = chshExact(rho).S;
    const I = mutualInformation(rho).mutualInformation;
    assert.ok(Math.abs(S - 2 * Math.SQRT2 * (1 - p)) < 1e-9);
    assert.ok(S < prevS + 1e-12, "S not decreasing at p=" + p);
    assert.ok(I < prevI + 1e-12, "I not decreasing at p=" + p);
    prevS = S;
    prevI = I;
  }
  console.log("depolarizing: S(0.292893) =", sCross.toFixed(6), " S(0.5) =", sHalf.toFixed(6),
    " I(0.5) =", mutualInformation(depolarize(bell, 0.5)).mutualInformation.toFixed(4));
});

test("T1/T2 damping reduces S and I(A:B) monotonically over t = 0..T1", () => {
  const bell = bellPhiPlus();
  const t1 = 100;
  const t2 = 80;
  let prevS = Infinity;
  let prevI = Infinity;
  const rows = [];
  for (let t = 0; t <= t1; t += 2) {
    const rho = applyT1T2(bell, t, t1, t2);
    const S = chshExact(rho).S;
    const I = mutualInformation(rho).mutualInformation;
    assert.ok(S <= prevS + 1e-12, "S increased at t=" + t);
    assert.ok(I <= prevI + 1e-9, "I increased at t=" + t);
    prevS = S;
    prevI = I;
    if (t % 20 === 0) rows.push("t=" + t + " S=" + S.toFixed(4) + " I=" + I.toFixed(4));
  }
  assert.ok(prevS < 2.828427 - 1);
  // Pure dephasing (T1 -> inf) stays monotonic for all t and I(A:B) -> 1 bit.
  let prevPD = Infinity;
  for (let t = 0; t <= 1000; t += 10) {
    const S = chshExact(applyT1T2(bell, t, Infinity, 80)).S;
    assert.ok(S <= prevPD + 1e-12);
    prevPD = S;
  }
  const sweep = noiseSweep({ t1, t2 });
  assert.equal(sweep.damping[sweep.damping.length - 1].t, t1);
  console.log("T1/T2 damping:", rows.join(" | "));
});

test("readout mitigation (p01 = p10 = 0.04) degrades raw S and inversion recovers it", () => {
  const bell = bellPhiPlus();
  const ideal = chshExact(bell).S;
  const run = runChsh(bell, { shots: 4096, seed: 13, readout: { p01: 0.04, p10: 0.04 } });
  assert.ok(run.rawS < ideal - 0.2, "raw=" + run.rawS);
  assert.ok(Math.abs(run.mitigatedS - ideal) < 0.05, "mitigated=" + run.mitigatedS);
  assert.ok(Math.abs(run.mitigatedS - ideal) < Math.abs(run.rawS - ideal));

  // Exact (infinite-shot) check: apply M, invert, recover the ideal outcome distribution.
  const M = assignmentMatrix2Q(0.04, 0.04);
  const colSums = [0, 1, 2, 3].map((j) => M.reduce((s, row) => s + row[j], 0));
  for (const s of colSums) assert.ok(Math.abs(s - 1) < 1e-12);
  const truth = [0.5, 0, 0, 0.5];
  const observed = M.map((row) => row.reduce((s, m, j) => s + m * truth[j], 0));
  const mitigated = mitigateReadout(observed, M).probabilities;
  mitigated.forEach((v, i) => assert.ok(Math.abs(v - truth[i]) < 1e-12));
  const clipped = mitigateReadout([0.5, 0.5, 0, 0], [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]).probabilities;
  assert.ok(Math.abs(clipped.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  console.log("readout: ideal S =", ideal.toFixed(6), " raw S =", run.rawS.toFixed(6), " mitigated S =", run.mitigatedS.toFixed(6));
});

test("von Neumann entropy handles mixed states", () => {
  const maxMixed = [[0.25, 0, 0, 0], [0, 0.25, 0, 0], [0, 0, 0.25, 0], [0, 0, 0, 0.25]].map((r) => r.map((v) => ({ re: v, im: 0 })));
  assert.ok(Math.abs(vonNeumannEntropy(maxMixed) - 2) < 1e-12);
});

test("Codex analyze(): product states report S <= 2, Bell-pair mode reports 2.828427", () => {
  const require = createRequire(import.meta.url);
  const dir = mkdtempSync(join(tmpdir(), "codex-"));
  const cjs = join(dir, "universal_codex.cjs");
  writeFileSync(cjs, readFileSync(join(quantumDir, "universal_codex.js")));
  const Codex = require(cjs);

  const classical = Codex.analyze(Codex.encode("QSAM", 0));
  assert.equal(classical.chshMode, "product");
  assert.ok(classical.chshS <= 2 && !classical.chshViolation);

  const zeros = Codex.analyze(Codex.encode("\u0000\u0000", 0.5));
  assert.equal(zeros.chshMode, "product");
  assert.ok(zeros.chshS <= 2 && !zeros.chshViolation, "product S=" + zeros.chshS);

  const bell = Codex.analyze(Codex.encode("QSAM", 0.5));
  assert.equal(bell.chshMode, "bell-pair");
  assert.ok(Math.abs(bell.chshS - 2.828427) < 1e-5 && bell.chshViolation);

  for (const [text, grav] of [["QSAM", 0], ["\u0000\u0000", 0.5], ["QSAM", 0.5], ["", 0.5]]) {
    const encoded = Codex.encode(text, grav);
    const mine = Codex.analyze(encoded);
    const lib = chshForEncoded(encoded);
    assert.ok(Math.abs(mine.chshS - lib.chshS) < 1e-6, "codex copy disagrees with module");
  }
  assert.ok(!Codex.toReport(Codex.encode("QSAM", 0)).includes("2.781"));
  console.log("codex: grav 0 S =", classical.chshS, " |+> only S =", zeros.chshS, " Bell-pair S =", bell.chshS);

  // The inline copy inside index.html must match too.
  const html = readFileSync(join(quantumDir, "index.html"), "utf8");
  assert.ok(!html.includes("2.781"), "hard-coded 2.781 still present");
  assert.ok(html.includes("codexChsh(encoded)"), "index.html analyze not wired");
  assert.ok(html.includes('from "./chsh-noise-score.js"'), "panel module not wired");
  assert.ok(html.includes('id="chsh-noise"'), "panel missing");
  const start = html.indexOf("const UniversalCodex = {");
  const end = html.indexOf("// ─── Module Exports ───", start);
  const inline = html.slice(start, end) + "\nmodule.exports = UniversalCodex;\n";
  const inlinePath = join(dir, "inline.cjs");
  writeFileSync(inlinePath, inline);
  const Inline = require(inlinePath);
  for (const [text, grav] of [["QSAM", 0], ["\u0000\u0000", 0.5], ["QSAM", 0.5]]) {
    const a = Inline.analyze(Inline.encode(text, grav));
    const b = Codex.analyze(Codex.encode(text, grav));
    assert.equal(a.chshS, b.chshS);
    assert.equal(a.chshMode, b.chshMode);
  }
});

test("no third-party AI brand names in the new module or panel", () => {
  const mod = readFileSync(join(quantumDir, "chsh-noise-score.js"), "utf8");
  const html = readFileSync(join(quantumDir, "index.html"), "utf8");
  const panelStart = html.indexOf('id="chsh-noise"');
  const panel = html.slice(panelStart, html.indexOf("</section>", panelStart)) + html.slice(html.indexOf('from "./chsh-noise-score.js"') - 20);
  for (const src of [mod, panel]) {
    assert.ok(!/puter|tavus|gemini|claude|chatgpt|openai|grok/i.test(src));
  }
});
