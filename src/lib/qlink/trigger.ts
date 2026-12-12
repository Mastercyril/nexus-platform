/**
 * Q-Link runs only after a QAI2 draft exists, and only for these triggers.
 */

export type TriggerInput = {
  userText: string;
  draft: string;
};

export type TriggerDecision = { consult: boolean; reason: string };

const RESEARCH = /\b(research|compare|analy[sz]e|summari[sz]e|sources?|literature|deep dive|look up|find out)\b/i;
const MATH = /\b(math|solve|prove|equation|calculate|probability|derive|how many|percent)\b|[0-9]\s*[-+*/^=]\s*[0-9]/i;
const CURRENT = /\b(today|tonight|latest|current|right now|this week|news|price|weather|who won|as of)\b/i;
const CHECK = /\b(check online|look (it |that )?up|search the web|verify online|double-check)\b/i;
const HEDGE = /\b(i'm not sure|i am not sure|not sure|i think|i believe|maybe|might be|possibly|unclear|i don't know|i do not know|cannot verify|can't verify|roughly|approximately)\b/i;

export function shouldConsultQLink(input: TriggerInput): TriggerDecision {
  const user = String(input.userText || "");
  const draft = String(input.draft || "");
  if (!draft.trim() || !user.trim()) return { consult: false, reason: "" };
  if (CHECK.test(user)) return { consult: true, reason: "check online" };
  if (RESEARCH.test(user)) return { consult: true, reason: "research" };
  if (MATH.test(user)) return { consult: true, reason: "math" };
  if (CURRENT.test(user)) return { consult: true, reason: "current facts" };
  if (HEDGE.test(draft)) return { consult: true, reason: "low confidence" };
  return { consult: false, reason: "" };
}
