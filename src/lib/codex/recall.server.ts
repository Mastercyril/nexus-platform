import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

type CodexRecall = {
  triggered: boolean;
  block: string;
  cards: Array<{ id: string; title: string; claim_ceiling: string; score: number }>;
};

function load() {
  return require("../../../api/_lib/codex-recall.mjs") as {
    recallCodexForPrompt: (prompt: string) => CodexRecall;
    scheduleCodexSync: () => void;
  };
}

export function recallCodexForPrompt(prompt: string): CodexRecall {
  return load().recallCodexForPrompt(prompt);
}

export function scheduleCodexSync() {
  load().scheduleCodexSync();
}
