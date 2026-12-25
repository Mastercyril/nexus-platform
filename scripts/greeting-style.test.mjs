import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isCasualChatPrompt, REPLY_STYLE_RULE } from "../api/_lib/reply-style.mjs";
import { recallCodexForPrompt } from "../api/_lib/codex-recall.mjs";
import chat from "../api/chat.js";
import { runQLang } from "../api/_lib/qlang/index.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const PROMPT_FILES = [
  "src/lib/prompts.ts",
  "src/lib/reply-style.ts",
  "src/lib/chamber.server.ts",
  "src/lib/engines/grok-bot.ts",
  "src/lib/agent-brain.ts",
  "api/chat.js",
  "qai2-v21/vercel/api/chat.js",
  "qai2-v21/ollama/Modelfile.qai2-xo-standalone",
  "qai2-v21/ollama/Modelfile.qai2-v21",
  "qai2-v21/ollama/Modelfile.qai2-v11",
  "qai2-v21/ollama/Modelfile.qai-xo-alpha",
  "modelfiles/Modelfile.qai2-codex-evolve",
  "qai2-codex-evolve/evolve_codex.py",
  "apps/extension/lib/brain.js",
];

const STYLE_NEEDLES = [
  "simple everyday conversation",
  "No greeting is necessary",
  "Symbols: h e l l o",
  "never dump unrequested physics/Codex jargon",
  "never repeat \"What's up\"",
  "Switch smoothly to deep technical/Codex precision",
];

test("system prompts no longer instruct Q to open with What's up", () => {
  for (const file of PROMPT_FILES) {
    const text = readFileSync(join(ROOT, file), "utf8");
    assert.equal(/Greeting when it fits:\s*What's up/i.test(text), false, file);
    assert.equal(/Greeting:\s*What's up/i.test(text), false, file);
  }
});

test("system prompts carry the multi-ability conversational style rule", () => {
  for (const file of [
    "src/lib/prompts.ts",
    "src/lib/reply-style.ts",
    "api/chat.js",
    "modelfiles/Modelfile.qai2-codex-evolve",
    "qai2-v21/ollama/Modelfile.qai2-xo-standalone",
    "qai2-codex-evolve/evolve_codex.py",
  ]) {
    const text = readFileSync(join(ROOT, file), "utf8");
    const hasRule = text.includes(REPLY_STYLE_RULE) || STYLE_NEEDLES.every((needle) => text.includes(needle) || text.includes("REPLY_STYLE_RULE"));
    assert.equal(hasRule || /REPLY_STYLE_RULE/.test(text), true, file);
    for (const needle of STYLE_NEEDLES) {
      if (file === "api/chat.js") {
        assert.match(text, /REPLY_STYLE_RULE/);
        continue;
      }
      if (file === "src/lib/prompts.ts") {
        assert.match(text, /REPLY_STYLE_RULE/);
        continue;
      }
      assert.equal(text.includes(needle) || text.includes("REPLY_STYLE_RULE"), true, `${file} missing ${needle}`);
    }
  }
  assert.match(REPLY_STYLE_RULE, /simple everyday conversation/);
  assert.match(readFileSync(join(ROOT, "src/lib/reply-style.ts"), "utf8"), /No greeting is necessary/);
  assert.match(readFileSync(join(ROOT, "modelfiles/Modelfile.qai2-codex-evolve"), "utf8"), /MESSAGE user Hello/);
  assert.match(readFileSync(join(ROOT, "modelfiles/Modelfile.qai2-codex-evolve"), "utf8"), /MESSAGE user How are you\?/);
});

test("casual greetings and arithmetic stay classified as everyday chat", () => {
  for (const prompt of ["Hello", "Hey", "How are you?", "17 * 23", "What is 17 * 23?"]) {
    assert.equal(isCasualChatPrompt(prompt), true, prompt);
  }
  assert.equal(isCasualChatPrompt("What is the canonical QSAM mint address?"), false);
  assert.equal(isCasualChatPrompt("Encode the bits 1011 in QLink"), false);
  assert.equal(isCasualChatPrompt("Explain muon g-2 with the Universal Codex"), false);
});

test("plain Hello and 17 * 23 do not recall unrelated Codex cards", () => {
  for (const prompt of ["Hello", "How are you?", "17 * 23", "What is 17 * 23?"]) {
    const recall = recallCodexForPrompt(prompt);
    assert.equal(recall.triggered, false, prompt);
    assert.deepEqual(recall.cards, []);
    assert.equal(recall.block, "");
    assert.doesNotMatch(recall.block, /Claim bc-01|bc-18 · 23-Operator|bc-01/);
  }
  const mint = recallCodexForPrompt("What is the canonical QSAM mint address?");
  assert.equal(mint.triggered, true);
  assert.match(mint.block, /48YZxAUXFcEG14kEWHyBBaEx1gabprkXxQsz2ViuPZPN/);
});

function mkRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
}

test("chat system prompt stays free of Codex card prefixes on Hello and 17 * 23", async () => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (_url, opts = {}) => {
    try { seen.push(JSON.parse(String(opts.body || "{}"))); } catch { seen.push({}); }
    return new Response(JSON.stringify({ message: { content: "Hello. Good to see you." } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    for (const prompt of ["Hello", "How are you?", "17 * 23"]) {
      seen.length = 0;
      const res = mkRes();
      await chat({ method: "POST", query: {}, url: "/api/chat", headers: {}, body: { prompt } }, res);
      assert.equal(res.code, 200, prompt);
      const sys = seen.map((payload) => JSON.stringify(payload)).join("\n");
      assert.doesNotMatch(sys, /Claim bc-01|bc-18 · 23-Operator|Universal Codex recall/);
      assert.doesNotMatch(sys, /Q-Genesis Active/);
      assert.match(sys, /simple everyday conversation/);
      assert.equal(res.body.codex_recall?.triggered, false, prompt);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Bell circuit QASM emits each measurement once", () => {
  const whole = runQLang(`
    qreg q[2]
    h q[0]
    cx q[0], q[1]
    measure q
  `);
  const split = runQLang(`
    qreg q[2]
    h q[0]
    cx q[0], q[1]
    measure q[0]
    measure q[1]
  `);
  for (const qasm of [whole.qasm, split.qasm]) {
    assert.match(qasm, /OPENQASM 2.0/);
    assert.equal((qasm.match(/measure q\[0\] -> c\[0\];/g) || []).length, 1, qasm);
    assert.equal((qasm.match(/measure q\[1\] -> c\[1\];/g) || []).length, 1, qasm);
    assert.equal((qasm.match(/measure q\[\d\] -> c\[\d\];/g) || []).length, 2, qasm);
  }
});
