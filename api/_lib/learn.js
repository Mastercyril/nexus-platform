// Learning signals (ported from QAI2 v16 evolve.py route weights + consciousness self-model blend):
// per-mind route weights in [0.3, 3.0] nudged by feedback; fitness = EMA of rewards and bench scores.
import { similarity } from './antiloop.js';
export const W_MIN = 0.3, W_MAX = 3.0;
const POS = /\b(thanks|thank you|great|perfect|awesome|exactly|love it|nice|that works|helpful|correct)\b/i;
const NEG = /\b(wrong|incorrect|not what i|that's not|thats not|no,|you already said|repeat(ing)? yourself|stuck|loop|again\?|doesn'?t help|useless)\b/i;

// implicit reward for the PREVIOUS assistant turn, judged from the new user message
export function implicitReward(userText, prevUserTexts = []) {
  const t = String(userText || '');
  const signals = [];
  let r = 0;
  if (POS.test(t)) { r += 0.5; signals.push('positive_followup'); }
  if (NEG.test(t)) { r -= 0.5; signals.push('negative_followup'); }
  const rep = prevUserTexts.slice(-3).some((p) => similarity(p, t) >= 0.6 || p.trim().toLowerCase() === t.trim().toLowerCase());
  if (rep) { r -= 0.5; signals.push('repeat_question'); }
  return { reward: Math.max(-1, Math.min(1, r)), signals };
}
export function applyWeight(weights, mind, reward, lr = 0.1) {
  const w = { ...(weights || {}) }; const cur = w[mind] ?? 1;
  w[mind] = +Math.min(W_MAX, Math.max(W_MIN, cur + lr * reward)).toFixed(4);
  return w;
}
// fitness in 0..100 = 0.85*old + 0.15*signal (signal mapped from reward -1..1 or bench 0..10)
export function blendFitness(old, signal01) { return +Math.min(100, Math.max(0, 0.85 * (old ?? 100) + 0.15 * 100 * signal01)).toFixed(2); }
