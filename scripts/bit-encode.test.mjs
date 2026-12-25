import assert from "node:assert/strict";
import test from "node:test";
import { encodeBits, encodePromptContext, QLINK_GF } from "../api/_lib/bit-encode.mjs";
import chat from "../api/chat.js";

function mkRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
}

test("QLink encoding of 1011 uses theta = bit*pi/2 + 1.058*pi/8 and roundtrips", () => {
  const packet = encodeBits("1011", "qlink");
  assert.equal(packet.bits, "1011");
  assert.equal(packet.g, QLINK_GF);
  assert.equal(packet.roundtrip_ok, true);
  assert.equal(packet.decoded, "1011");
  const zero = 1.058 * Math.PI / 8;
  const one = Math.PI / 2 + zero;
  assert.ok(Math.abs(packet.thetas[0] - one) < 1e-12);
  assert.ok(Math.abs(packet.thetas[1] - zero) < 1e-12);
  assert.ok(Math.abs(packet.thetas[2] - one) < 1e-12);
  assert.ok(Math.abs(packet.thetas[3] - one) < 1e-12);
});

test("encode prompt returns verified values instead of model arithmetic", async () => {
  const ctx = encodePromptContext("Encode the bits 1011 in QLink");
  assert.equal(ctx.triggered, true);
  assert.equal(ctx.exclusive, true);
  assert.match(ctx.reply, /1011/);
  assert.match(ctx.block, /Verified bit encoding/);
  const res = mkRes();
  await chat({ method: "POST", query: {}, url: "/api/chat", headers: {}, body: { prompt: "Encode the bits 1011 in QLink" } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.engine, "local-encode");
  assert.equal(res.body.encoding.decoded, "1011");
  assert.equal(res.body.version, "21.3.0");
  assert.match(res.body.reply, /Decode roundtrip: `1011`/);
});

test("QSAM encode uses position-dependent gains", () => {
  const packet = encodeBits("1011", "qsam");
  assert.equal(packet.mode, "qsam");
  assert.equal(packet.roundtrip_ok, true);
  assert.notEqual(packet.g_factors[0], packet.g_factors[3]);
});
