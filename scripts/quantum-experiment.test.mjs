import test from "node:test";
import assert from "node:assert/strict";
import quantum from "../api/quantum.js";
import {
  buildExperiment,
  chooseQubits,
  messageBits,
  qsamOffset,
  scoreExperiment,
} from "../api/_lib/quantum-experiment.mjs";

function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Independent state-vector run of the emitted OpenQASM. Unlinked qubits are simulated apart. */
function simulate(qasm, shots, random) {
  const lines = qasm.split("\n");
  const measured = lines
    .map((l) => l.match(/^c\[(\d+)\] = measure \$(\d+);$/))
    .filter(Boolean)
    .map((m) => [Number(m[1]), Number(m[2])]);
  const linked = lines.some((l) => l.startsWith("cz "));
  const groups = linked ? [measured.map((m) => m[1])] : measured.map((m) => [m[1]]);
  const out = Array(shots).fill(0n);
  for (const group of groups) {
    const size = 1 << group.length;
    let re = new Float64Array(size);
    let im = new Float64Array(size);
    re[0] = 1;
    for (const line of lines) {
      let m;
      if ((m = line.match(/^rz\(([-\d.]+)\) \$(\d+);$/)) && group.includes(Number(m[2]))) {
        const k = group.indexOf(Number(m[2]));
        for (let i = 0; i < size; i++) {
          const a = ((i >> k) & 1 ? 1 : -1) * (Number(m[1]) / 2);
          const [x, y] = [re[i], im[i]];
          re[i] = x * Math.cos(a) - y * Math.sin(a);
          im[i] = x * Math.sin(a) + y * Math.cos(a);
        }
      } else if ((m = line.match(/^sx \$(\d+);$/)) && group.includes(Number(m[1]))) {
        const k = group.indexOf(Number(m[1]));
        for (let i = 0; i < size; i++) {
          if ((i >> k) & 1) continue;
          const j = i | (1 << k);
          const [a, b, c, d] = [re[i], im[i], re[j], im[j]];
          re[i] = (a - b + c + d) / 2;
          im[i] = (a + b - c + d) / 2;
          re[j] = (a + b + c - d) / 2;
          im[j] = (-a + b + c + d) / 2;
        }
      } else if ((m = line.match(/^cz \$(\d+), \$(\d+);$/))) {
        const [p, q] = [group.indexOf(Number(m[1])), group.indexOf(Number(m[2]))];
        for (let i = 0; i < size; i++)
          if ((i >> p) & 1 && (i >> q) & 1) {
            re[i] = -re[i];
            im[i] = -im[i];
          }
      }
    }
    for (let s = 0; s < shots; s++) {
      let u = random();
      let v = 0;
      while (v < size - 1 && (u -= re[v] ** 2 + im[v] ** 2) > 0) v++;
      group.forEach((q, k) => {
        if ((v >> k) & 1) out[s] |= 1n << BigInt(measured.find((m) => m[1] === q)[0]);
      });
    }
  }
  return { data: { c: { samples: out.map((v) => "0x" + v.toString(16)), num_bits: measured.length } } };
}

const line = Array.from({ length: 39 }, (_, i) => [i, i + 1]);
const calibrated = {
  qubits: Array.from({ length: 40 }, (_, q) => [{ name: "readout_error", value: q === 3 ? 0.4 : 0.01 }]),
  gates: line.map((qubits) => ({
    gate: "cz",
    qubits,
    parameters: [{ name: "gate_error", value: qubits[0] >= 20 && qubits[0] < 25 ? 0.001 : 0.01 }],
  })),
};

test("ideal hardware passes every rule", () => {
  const bits = messageBits("QAI");
  const q = chooseQubits({ coupling_map: line }, calibrated, bits.length);
  assert.deepEqual([...q.chain].sort((a, b) => a - b), [20, 21, 22, 23, 24, 25]);
  assert.ok(!q.dataQubits.includes(3));
  const random = rng(7);
  const score = scoreExperiment(
    buildExperiment({ bits, ...q }).map((c) => simulate(c, 4096, random)),
    bits,
  );
  assert.equal(score.qsam_scaled.decoded, bits);
  assert.equal(score.qsam_scaled.majority_bit_errors, 0);
  assert.equal(score.qsam_scaled.text, "QAI");
  assert.ok(score.qsam_original.majority_bit_errors > 0);
  assert.ok(Math.abs(score.chsh.S - 2 * Math.SQRT2) < 0.1, String(score.chsh.S));
  assert.equal(score.chsh.pass, true);
  assert.ok(score.ghz.fidelity_at_least > 0.99);
});

test("random noise fails, and the sent bits do not influence decoding", () => {
  const random = rng(11);
  const noise = (width) => ({
    data: { c: { samples: Array.from({ length: 2048 }, () => "0x" + Math.floor(random() * 2 ** width).toString(16)) } },
  });
  const results = [24, 24, 2, 2, 2, 2, 6, 6].map(noise);
  const a = scoreExperiment(results, messageBits("QAI"));
  const b = scoreExperiment(results, messageBits("zzz"));
  assert.equal(a.chsh.pass, false);
  assert.equal(a.ghz.pass, false);
  assert.ok(a.qsam_scaled.bit_errors > 0);
  assert.equal(a.qsam_scaled.decoded, b.qsam_scaled.decoded);
});

test("scaled encoding keeps 0 and 1 at least half apart at every position", () => {
  const p = (t) => Math.sin(t / 2) ** 2;
  for (const n of [8, 16, 24, 32])
    for (let i = 0; i < n; i++) {
      const o = qsamOffset(i, n, true);
      assert.ok(p(o + Math.PI / 2) - p(o) >= 0.5);
      assert.ok(p(o) < 0.5 && p(o + Math.PI / 2) > 0.5);
    }
});

test("start and result talk to IBM and find the instance from the key", async (t) => {
  const crn = "crn:v1:bluemix:public:quantum-computing:us-east:a/x:y::";
  let posted;
  let polls = 0;
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const u = String(url);
    if (u.includes("iam.cloud")) return Response.json({ access_token: "t" });
    if (u.includes("resource-controller")) return Response.json({ resources: [{ state: "active", crn }] });
    assert.equal(init.headers["Service-CRN"], crn);
    if (u.endsWith("/backends"))
      return Response.json({
        devices: [
          { name: "ibm_busy", status: { name: "online" }, queue_length: 9 },
          { name: "ibm_free", status: { name: "online" }, queue_length: 0 },
          { name: "ibm_down", status: { name: "offline" }, queue_length: 0 },
        ],
      });
    if (u.endsWith("/configuration")) return Response.json({ coupling_map: line });
    if (u.endsWith("/properties")) return Response.json(calibrated);
    if (u.endsWith("/jobs")) {
      posted = JSON.parse(init.body);
      return Response.json({ id: "job1", backend: posted.backend });
    }
    if (u.endsWith("/results")) {
      const random = rng(3);
      return Response.json({ results: posted.params.pubs.map(([c, , s]) => simulate(c, s, random)) });
    }
    return Response.json({ id: "job1", backend: "ibm_free", tags: posted.tags, state: { status: polls++ ? "Completed" : "Queued" } });
  });
  const call = async (body) => {
    const res = { headers: {}, setHeader() {}, end(v) { this.value = JSON.parse(v); } };
    await quantum({ method: "POST", url: "/api/quantum", headers: { "x-ibm-api-key": "k" }, body }, res);
    return res;
  };
  assert.equal((await call({ op: "experiment-start", shots: 99999 })).statusCode, 400);
  assert.equal(posted, undefined);
  const start = (await call({ op: "experiment-start", message: "Q", shots: 1024 })).value;
  assert.equal(start.backend, "ibm_free");
  assert.equal(posted.params.version, 2);
  assert.equal(posted.params.pubs.length, 8);
  assert.equal((await call({ op: "experiment-result", jobId: "job1" })).value.status, "Queued");
  const done = (await call({ op: "experiment-result", jobId: "job1" })).value;
  assert.equal(done.qsam_scaled.text, "Q");
  assert.equal(done.chsh.pass, true);
  assert.equal(done.ghz.pass, true);
});
