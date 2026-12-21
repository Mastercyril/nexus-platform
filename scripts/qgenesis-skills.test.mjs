import assert from "node:assert/strict";
import test from "node:test";
import {
  QGENESIS_SKILLS,
  qtokenPacket,
  qgenesisRoute,
  qgenesisPreamble,
  auditReply,
} from "../api/_lib/qgenesis-skills.mjs";
import { extractConcepts, linkThreads, memoryPreamble } from "../api/_lib/recall.mjs";
import { qlinkInterconnect } from "../api/_lib/qlink-mesh.mjs";

test("Q-Token phase packet stays bounded and deterministic", () => {
  const a = qtokenPacket("QSAM Universal Codex test");
  const b = qtokenPacket("QSAM Universal Codex test");
  assert.deepEqual(a, b);
  assert.equal(a.nBits, 16);
  assert.ok(a.phaseMean >= 0 && a.phaseMean <= 1);
});

test("Q-Genesis routes entities, ESCORT jobs, and loads at most 2 skills", () => {
  const q = qgenesisRoute("Build an OpenQASM circuit for IBM Torino using QSAM and verify the evidence");
  assert.equal(q.entity, "NEXUS");
  assert.equal(q.job, "qubit");
  assert.ok(q.skills.includes("qgenesis-quantum-stack"));
  assert.ok(q.skills.length <= 2);

  const mem = qgenesisRoute("Remember this thread in my Nexus number memory bank on puter and wordpress");
  assert.equal(mem.entity, "GENESIS");
  assert.ok(mem.skills.includes("qgenesis-memory-graph"));

  const pre = qgenesisPreamble(q);
  assert.match(pre, /\[Q-Genesis Active\]/);
  assert.match(pre, /Q-Genesis Quantum Stack/);
  assert.ok(QGENESIS_SKILLS.length >= 5);
});

test("Anti-hallucination gate flags unverified IBM job IDs and live hardware claims", () => {
  const clean = auditReply("This is a classical analog simulation of QSAM.");
  assert.equal(clean.ok, true);

  const bad = auditReply("I ran live on ibm_torino with job_id: d5098l7g0u6s73dbio30.");
  assert.equal(bad.ok, false);
  assert.ok(bad.flags.includes("unverified_job_id"));
  assert.ok(bad.flags.includes("unverified_live_hardware_claim"));

  const grounded = auditReply("I ran live on ibm_torino with job_id: d5098l7g0u6s73dbio30.", { hasToolEvidence: true });
  assert.equal(grounded.ok, true);
});

test("Neural-inspired thread memory auto-links related threads and formats preamble", () => {
  const c1 = extractConcepts("Building QSAM circuit on IBM Torino for Q-Genesis");
  const c2 = extractConcepts("Testing QSAM noise suppression on IBM Torino");
  const existing = [{ id: "t-1", summary: "First QSAM run", concepts: c1, links: [] }];
  const links = linkThreads(existing, c2);
  assert.deepEqual(links, ["t-1"]);

  const pre = memoryPreamble(["My name is Joseph"], ["First QSAM run"]);
  assert.match(pre, /My name is Joseph/);
  assert.match(pre, /auto-linked memory graph/);
});

test("QLink mesh interconnects multiple models and synthesizes cleanly", async () => {
  let calls = 0;
  const fakeFetch = async (_url, init) => {
    calls += 1;
    const body = JSON.parse(init.body);
    return new Response(
      JSON.stringify({ message: { content: `Answer from ${body.model} (#${calls})` } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  const out = await qlinkInterconnect("Explain QSAM phase packets", {
    models: ["josephdougherty483/qai2", "josephdougherty483/qai2-qtransform"],
    fetchImpl: fakeFetch,
  });
  assert.equal(out.ok, true);
  assert.deepEqual(out.interconnected, ["josephdougherty483/qai2", "josephdougherty483/qai2-qtransform"]);
  assert.equal(calls, 3); // 2 parallel models + 1 QAI2 synthesis pass
  assert.equal(out.audit.ok, true);
});

import { looksLikeSecret } from "../api/_lib/recall.mjs";

test("Multi-AI hardening: entropy secret scanner, verified job allowlist, and recalled_context delimiters", () => {
  assert.equal(looksLikeSecret("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0"), true);
  assert.equal(looksLikeSecret("I am building QSAM circuits on IBM Torino."), false);

  const allowed = auditReply("Confirmed job_id: d5098l7g0u6s73dbio30.", { verifiedJobIds: ["d5098l7g0u6s73dbio30"] });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.evidenceTier, "verified_hardware");

  const wrapped = memoryPreamble(["My name is Joseph"], ["QSAM run"]);
  assert.match(wrapped, /<recalled_context>/);
  assert.match(wrapped, /<\/recalled_context>/);
});

test("Q-Token computes lossless roundtrip decode, Von Neumann entropy proxy, R18 score, and 4_1 knot sector", () => {
  const pkt = qtokenPacket("Universal Codex Pi QSAM test", 16);
  assert.equal(pkt.roundtripOk, true);
  assert.ok(pkt.entropyH >= 0 && pkt.entropyH <= 1);
  assert.ok(pkt.r18 > 0 && pkt.r18 <= 1.2);
  assert.ok(pkt.knotSector >= 1 && pkt.knotSector <= 8);
});
