import { test } from "node:test";
import assert from "node:assert/strict";
import { runQudit, decodeCounts } from "../api/_lib/qudit.mjs";
import { quditCommand } from "../src/lib/qudit-command.ts";
import quantum from "../api/quantum.js";
import mcp from "../api/mcp.js";
import { checkedArithmetic } from "../api/_lib/arithmetic.mjs";

const gates = [{ op: "F" }, { op: "SUM" }];
test("d=3..9: Fourier and SUM give normalized correlated levels", () => {
  for (let d = 3; d <= 9; d++) {
    const result = runQudit({ d, registers: 2, gates });
    assert.equal(result.submitted, false);
    assert.equal(result.unused, 2 ** result.qubits - d * d);
    assert.equal(new Set(result.outcomes.map((o) => o.bits)).size, d * d);
    for (const {
      level: [a, b],
      probability,
    } of result.outcomes)
      assert.ok(Math.abs(probability - (a === b ? 1 / d : 0)) < 1e-12);
    assert.match(result.qasm, /OPENQASM 3.0/);
  }
});

test("leakage includes unused states even if every shot leaked", () => {
  const a = decodeCounts({ d: 3, counts: { 11: 6, 10: 2 } });
  assert.equal(a.leakage, 0.25);
  assert.equal(a.outcomes[2].raw, 0.75);
  assert.equal(a.outcomes[2].conditional, 1);
  const b = decodeCounts({ d: 3, counts: { 10: 1 } });
  assert.equal(b.leakage, 1);
  assert.ok(b.outcomes.every((row) => row.conditional === null));
});

test("reject invalid dimensions, operations, angles, width, counts and overflow", () => {
  for (const data of [
    { d: 2 },
    { d: 10 },
    { d: 3.5 },
    { registers: 0 },
    { initial: [3] },
    { gates: [{ op: "SUM" }] },
    { gates: [{ op: "H" }] },
    { gates: [{ op: "R", a: 1, b: 0, theta: NaN, phi: 0 }] },
    { gates: Array(65).fill({ op: "X" }) },
    { counts: {} },
    { counts: { 1: 4 } },
    { counts: { "00": -1 } },
    { counts: { "00": Number.MAX_SAFE_INTEGER, "01": 1 } },
  ])
    assert.throws(() => runQudit({ d: 3, ...data }), RangeError);
});

test("chat command, API and MCP all simulate offline and reject invalid requests", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected network access");
  });
  const cmd = quditCommand("/qudit 3");
  assert.match(cmd.summary, /No hardware job/);
  assert.equal(cmd.content.match(/33\.33333%/g).length, 3);
  assert.match(quditCommand("/qudit 2").summary, /3 through 9/);
  const call = async (handler, body) => {
    const res = {
      setHeader() {},
      status(n) {
        this.statusCode = n;
        return this;
      },
      json(v) {
        this.value = v;
      },
      end(s) {
        this.value = JSON.parse(s);
      },
    };
    await handler({ method: "POST", url: "/", headers: {}, body }, res);
    return res;
  };
  const args = { d: 3, registers: 2, gates };
  const http = await call(quantum, { op: "qudit", ...args });
  assert.equal(http.statusCode, 200);
  assert.equal((await call(quantum, { op: "qudit", d: 2 })).statusCode, 400);
  const rpc = (arguments_) =>
    call(mcp, {
      method: "tools/call",
      id: 1,
      params: { name: "qudit_simulate", arguments: arguments_ },
    });
  const out = (await rpc(args)).value.result.structuredContent;
  assert.equal(out.qasm, http.value.qasm);
  assert.equal(out.submitted, false);
  assert.ok((await rpc({ d: 12 })).value.error);
  assert.equal(network.mock.callCount(), 0);
});

test("QLang checks only isolated, safe two-integer arithmetic", () => {
  assert.equal(checkedArithmetic("What is 8 plus 4?").value, 12);
  assert.equal(checkedArithmetic("7 - 10").value, -3);
  assert.equal(checkedArithmetic("Compute 5 × 12").value, 60);
  assert.equal(checkedArithmetic("21 divided by 3").value, 7);
  for (const s of ["7/0", "5/2", "explain 8+4", "1+1; run", "x+4", "4+2=6?"])
    assert.equal(checkedArithmetic(s), null);
});
