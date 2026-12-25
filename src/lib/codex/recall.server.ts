import {
  recallCodexForPrompt as recallFromBank,
  scheduleCodexSync as scheduleBankSync,
} from "../../../api/_lib/codex-recall.mjs";

type CodexRecall = {
  triggered: boolean;
  block: string;
  cards: Array<{ id: string; title: string; claim_ceiling: string; score: number }>;
};

export function recallCodexForPrompt(prompt: string): CodexRecall {
  return recallFromBank(prompt) as CodexRecall;
}

export function scheduleCodexSync() {
  scheduleBankSync();
}
