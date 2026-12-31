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
const ASK_QLINK = /\b(q-?link|qlink specialist|consult(?:ing)? q(?:link)?|ask(?:ing)? qlink)\b/i;
const SCIENTIST_DOMAIN =
  /\b(universal[- ]codex(?:[- ]pi)?|codex[- ]pi|q-?tokens?|qsam|qai2|13th chamber|quantum(?: research)?|scientist)\b/i;

export type ScientistTriggerInput = TriggerInput & {
  askedQLink?: boolean;
};

export function qlinkQueryFromBody(body: Record<string, unknown> | null | undefined): string {
  if (!body || typeof body !== "object") return "";
  const direct = [body.userText, body.prompt, body.message, body.query, body.question, body.text]
    .map((value) => String(value || "").trim())
    .find(Boolean);
  if (direct) return direct;
  const messages = Array.isArray(body.messages) ? body.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const row = messages[i] as { role?: string; content?: string } | undefined;
    if (row && String(row.role || "user") === "user" && String(row.content || "").trim()) {
      return String(row.content).trim();
    }
  }
  return String(body.draft || "").trim();
}

export function shouldConsultScientist(input: ScientistTriggerInput): TriggerDecision {
  const user = String(input.userText || "").trim();
  const draft = String(input.draft || "").trim();
  const query = user || draft;
  if (!query) return { consult: false, reason: "no query" };
  if (input.askedQLink) return { consult: true, reason: "qlink request" };
  if (ASK_QLINK.test(query)) return { consult: true, reason: "asked qlink" };
  if (SCIENTIST_DOMAIN.test(query)) return { consult: true, reason: "scientist domain" };
  const existing = shouldConsultQLink({ userText: user || query, draft: draft || query });
  if (existing.consult) return existing;
  return { consult: false, reason: "" };
}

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
