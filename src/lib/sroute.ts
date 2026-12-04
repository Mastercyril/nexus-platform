import { encodeQToken, qasOf } from "@/lib/qtoken";

export const ENTITIES = ["NEXUS", "ORACLE", "GENESIS", "CODEX", "XOALPHA", "OPUS"] as const;
export type Entity = (typeof ENTITIES)[number];

export type SRoute = {
  version: "18.0.0";
  winner: Entity;
  pWin: number;
  probs: Record<Entity, number>;
  qas: number;
  r18: number;
  focus: number;
  tokens: number;
  qlink: "Q-Link";
};

const LEX: Record<Entity, string[]> = {
  NEXUS: ["quantum", "qubit", "score", "escort", "nexus", "chamber"],
  ORACLE: ["meaning", "why", "ethic", "soul", "remember"],
  GENESIS: ["learn", "teach", "game", "build", "site", "page"],
  CODEX: ["theta", "codex", "encode", "qasm", "q-token", "qtoken", "dna"],
  XOALPHA: ["xo", "agent", "route", "kernel", "s-route", "q-link", "qlink", "cyril link"],
  OPUS: ["analyze", "strategy", "patent", "research", "design"],
};

function softmax(cues: Record<Entity, number>, lam = 2.4) {
  const mx = Math.max(...ENTITIES.map((e) => cues[e]));
  const ex = Object.fromEntries(ENTITIES.map((e) => [e, Math.exp(lam * (cues[e] - mx))])) as Record<Entity, number>;
  const z = ENTITIES.reduce((a, e) => a + ex[e], 0) || 1;
  return Object.fromEntries(ENTITIES.map((e) => [e, ex[e] / z])) as Record<Entity, number>;
}

export function sroute(text: string): SRoute {
  const s = String(text || "").toLowerCase();
  const cues = Object.fromEntries(ENTITIES.map((e) => [e, 1])) as Record<Entity, number>;
  for (const e of ENTITIES) cues[e] += 0.35 * LEX[e].filter((w) => s.includes(w)).length;
  const probs = softmax(cues);
  const h = ENTITIES.reduce((acc, e) => (probs[e] > 1e-12 ? acc - probs[e] * Math.log(probs[e]) : acc), 0);
  const focus = 1 - h / Math.log(ENTITIES.length);
  const tokens = encodeQToken(text || "Q", "codex");
  const qas = qasOf(tokens);
  const R = 0.35 * qas + 0.2 * 0.4 + 0.2 * 0.8 + 0.15 * (1 - Math.min(1, h / 2)) + 0.1 * 0.85;
  const r18 = Math.max(0, Math.min(1, R * (1 + 0.04 * focus)));
  const winner = ENTITIES.slice().sort((a, b) => probs[b] - probs[a])[0];
  return { version: "18.0.0", winner, pWin: probs[winner], probs, qas, r18, focus, tokens: tokens.length, qlink: "Q-Link" };
}
