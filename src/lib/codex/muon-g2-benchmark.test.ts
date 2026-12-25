import assert from "node:assert/strict";
import test from "node:test";
import { MUON_BASELINES, runMuonG2Benchmark, testMuonHypothesis } from "./muon-g2-benchmark.ts";

test("muon g-2 benchmark keeps exact published WP20 WP25 and world-average figures", () => {
  assert.equal(MUON_BASELINES.experiment.worldAverage.value, 116592071.5);
  assert.equal(MUON_BASELINES.experiment.worldAverage.uncertainty, 14.5);
  assert.equal(MUON_BASELINES.experiment.fermilabFinal.value, 116592070.5);
  assert.equal(MUON_BASELINES.standardModel.wp20.total, 116591810.0);
  assert.equal(MUON_BASELINES.standardModel.wp20.uncertainty, 43.0);
  assert.equal(MUON_BASELINES.standardModel.wp25.total, 116592033.0);
  assert.equal(MUON_BASELINES.standardModel.wp25.uncertainty, 62.0);
});

test("muon g-2 benchmark reports WP25 agreement and keeps the claim ceiling", () => {
  const out = runMuonG2Benchmark({ trials: 200 });
  assert.equal(out.version, "1.2.0");
  assert.equal(out.execution, "classical");
  assert.ok(out.standardModelTensions.wp25VsExp.sigma < 1);
  assert.ok(out.standardModelTensions.wp20VsExp.sigma > 5);
  assert.match(out.claim_ceiling, /does NOT prove any knot-topology or Universal Codex mechanism/);
  const hyp = testMuonHypothesis({ deltaAmu_1e11: 10, baseModel: "wp25" });
  assert.match(hyp.claim_ceiling, /does not prove a physical mechanism/);
});
