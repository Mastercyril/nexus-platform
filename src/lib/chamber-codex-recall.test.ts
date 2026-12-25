import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { chamberChat } from "./chamber.server.ts";
import { recallCodexForPrompt } from "./codex/recall.server.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("page-chat server function recalls the canonical QSAM mint", async () => {
  const recall = recallCodexForPrompt("What is the canonical QSAM mint address?");
  assert.equal(recall.triggered, true);
  assert.match(recall.block, /48YZxAUXFcEG14kEWHyBBaEx1gabprkXxQsz2ViuPZPN/);

  let system = "";
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(String(options?.body || "{}"));
    system = body.messages?.[0]?.content || "";
    return Response.json({ message: { content: "Canonical mint recalled." } });
  };
  const result = await chamberChat({
    messages: [{ role: "user", content: "What is the canonical QSAM mint address?" }],
    fallback: false,
    lane: "house",
    qlink: false,
  });
  assert.equal(result.ok, true);
  assert.match(system, /48YZxAUXFcEG14kEWHyBBaEx1gabprkXxQsz2ViuPZPN/);
  assert.match(system, /Claim ceiling:/);
});

test("plain Hello does not inject unrelated Codex cards into chamber chat", async () => {
  let system = "";
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(String(options?.body || "{}"));
    system = body.messages?.[0]?.content || "";
    return Response.json({ message: { content: "Hello. Good to see you." } });
  };
  const result = await chamberChat({
    messages: [{ role: "user", content: "Hello" }],
    fallback: false,
    lane: "house",
    qlink: false,
  });
  assert.equal(result.ok, true);
  assert.match(system, /simple everyday conversation/);
  assert.doesNotMatch(system, /Claim bc-01|bc-18 · 23-Operator|Universal Codex recall/);
});

test("page chat returns verified QLink angles for bit encoding", async () => {
  const result = await chamberChat({
    messages: [{ role: "user", content: "Encode the bits 1011 in QLink" }],
    fallback: false,
    lane: "house",
    qlink: false,
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.match(result.text, /1011/);
    assert.match(result.text, /Decode roundtrip/);
    assert.doesNotMatch(result.text, /0101|001101/);
  }
});
