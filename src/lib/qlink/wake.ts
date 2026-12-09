/**
 * Per-user evolve clock. Q wakes about every three hours, with stable jitter.
 */

export const EVOLVE_INTERVAL_MS = 3 * 60 * 60 * 1000;
export const EVOLVE_JITTER_MS = 15 * 60 * 1000;
export const LISTEN_MS = 5 * 60 * 1000;

export type EvolveEntry = {
  id: string;
  subject: string;
  summary: string;
  question: string;
  heard: string;
  reply: string;
  ts: number;
};

export function evolveJitterMs(userCode: string): number {
  let h = 2166136261;
  const s = String(userCode || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const unit = (h >>> 0) / 4294967295;
  return Math.round((unit * 2 - 1) * EVOLVE_JITTER_MS);
}

/** Next run is last run plus 3 hours, shifted by this user's jitter. */
export function nextEvolveAt(lastRunAt: number, userCode: string): number {
  return lastRunAt + EVOLVE_INTERVAL_MS + evolveJitterMs(userCode);
}

/** Missing schedule is due, so a load or a visible tab can run it. */
export function isEvolveDue(now: number, nextAt: number | null | undefined): boolean {
  if (nextAt == null || !Number.isFinite(nextAt) || nextAt <= 0) return true;
  return now >= nextAt;
}

export function gapSubjects(entries: { subject: string }[], catalog: readonly string[]): string[] {
  const have = new Set(entries.map((entry) => entry.subject.toLowerCase()));
  return catalog.filter((subject) => !have.has(subject.toLowerCase()));
}

export function matchSubject(reply: string, choices: readonly string[]): string {
  const text = String(reply || "").toLowerCase();
  const hit = choices.find((subject) => text.includes(subject.toLowerCase()));
  return hit || choices[0] || "Entropy";
}

export function learnPrompt(gaps: readonly string[]): string {
  return `Choose one unused topic for a study note. Reply with only the topic name from this list:\n${gaps.slice(0, 16).join("\n")}`;
}

export function questionPrompt(subject: string, summary: string, evidence = ""): string {
  const extra = evidence ? `\nExtra notes: ${evidence}` : "";
  return `Write one spoken question under 40 words about ${subject}. Use this reading:\n${summary.slice(0, 700)}${extra}\nQuestion only.`;
}

export function replyPrompt(subject: string, question: string, heard: string, summary: string): string {
  return [
    `Topic: ${subject}`,
    `Question asked aloud: ${question}`,
    `What the person said: ${heard || "(they did not answer)"}`,
    `Reading: ${summary.slice(0, 700)}`,
    "Write a specific reply under 80 words. Do not answer with only the word Kept.",
  ].join("\n");
}

export function wikiSummaryUrl(subject: string): string {
  const title = encodeURIComponent(subject.replace(/ /g, "_"));
  return `https://en.wikipedia.org/api/rest_v1/page/summary/${title}`;
}

export function summaryFromPageText(raw: string): string {
  const text = String(raw || "").trim();
  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text) as { extract?: string };
      if (typeof parsed.extract === "string" && parsed.extract.trim()) {
        return parsed.extract.replace(/\s+/g, " ").trim().slice(0, 900);
      }
    } catch {
      /* page text is not JSON */
    }
  }
  return text.replace(/\s+/g, " ").trim().slice(0, 900);
}

export function readEvolveCache(raw: string | null): EvolveEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as EvolveEntry[];
    return Array.isArray(parsed) ? parsed.slice(-80) : [];
  } catch {
    return [];
  }
}

type Ask = (prompt: string) => Promise<string>;

export async function planWake(input: {
  entries: { subject: string }[];
  catalog: readonly string[];
  ask: Ask;
  readSummary: (subject: string) => Promise<string>;
  consult?: (draft: string, userText: string) => Promise<{ text?: string; skipped?: boolean; consulted?: boolean } | null>;
}): Promise<{ subject: string; summary: string; question: string }> {
  const gaps = gapSubjects(input.entries, input.catalog);
  const choices = gaps.length ? gaps : input.catalog;
  let subject = choices[0] || "Entropy";
  try {
    subject = matchSubject(await input.ask(learnPrompt(choices)), choices);
  } catch {
    /* keep the first gap */
  }
  let summary = "";
  try {
    summary = summaryFromPageText(await input.readSummary(subject));
  } catch {
    summary = "";
  }
  if (!summary) summary = subject;
  let evidence = "";
  if (input.consult) {
    try {
      const extra = await input.consult(summary, `What is worth knowing about ${subject}?`);
      if (extra && !extra.skipped && extra.consulted && extra.text) evidence = extra.text.slice(0, 700);
    } catch {
      evidence = "";
    }
  }
  let question = `I read about ${subject}. ${summary.slice(0, 160)} What do you think?`;
  try {
    const written = (await input.ask(questionPrompt(subject, summary, evidence))).trim();
    if (written) question = written.replace(/^["']|["']$/g, "").slice(0, 500);
  } catch {
    /* keep the reading question */
  }
  return { subject, summary, question };
}

export async function answerWake(input: {
  subject: string;
  question: string;
  heard: string;
  summary: string;
  ask: Ask;
}): Promise<string> {
  try {
    const reply = (await input.ask(replyPrompt(input.subject, input.question, input.heard, input.summary))).trim();
    if (reply && !/^kept\.?$/i.test(reply)) return reply.slice(0, 1200);
  } catch {
    /* a reading-based reply still replaces the canned line */
  }
  const clip = input.summary.replace(/\s+/g, " ").trim().slice(0, 220);
  if (input.heard.trim()) {
    return `You said “${input.heard.trim().slice(0, 180)}” about ${input.subject}. ${clip} I saved that with the reading.`;
  }
  return `I read about ${input.subject}. ${clip} I saved the note.`;
}
