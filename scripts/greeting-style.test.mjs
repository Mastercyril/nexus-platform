import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RULE = "Answer directly; never open replies or sentences with 'What's up' or repeated greetings.";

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

test("system prompts no longer instruct Q to open with What's up", () => {
  for (const file of PROMPT_FILES) {
    const text = readFileSync(join(ROOT, file), "utf8");
    assert.equal(/Greeting when it fits:\s*What's up/i.test(text), false, file);
    assert.equal(/Greeting:\s*What's up/i.test(text), false, file);
  }
});

test("system prompts carry the direct-answer style rule", () => {
  for (const file of [
    "src/lib/prompts.ts",
    "src/lib/reply-style.ts",
    "api/chat.js",
    "modelfiles/Modelfile.qai2-codex-evolve",
    "qai2-v21/ollama/Modelfile.qai2-xo-standalone",
    "qai2-codex-evolve/evolve_codex.py",
  ]) {
    const text = readFileSync(join(ROOT, file), "utf8");
    assert.equal(
      /never open replies or sentences with 'What's up'/i.test(text) || /REPLY_STYLE_RULE/.test(text),
      true,
      file,
    );
  }
  assert.equal(RULE.includes("What's up"), true);
});
