/**
 * Deep Assist auto picker for the free browser lane.
 * Chooses a model by what the user asked, with no model call and no network.
 * Lightest model first so each visitor's free monthly allowance lasts.
 * Display names stay 13th Chamber. Model ids are internal.
 */

export type AssistKind = "chat" | "reason" | "code" | "research" | "vision";

export type AssistPick = {
  kind: AssistKind;
  /** Shown to the user. */
  label: string;
  /** Tried in order; stops at the first that answers. */
  models: string[];
};

const CODE = /\b(code|function|bug|debug|refactor|compile|script|regex|sql|typescript|python|javascript|c#|c\+\+|unity|unreal|api|stack ?trace|error:)\b|```/i;
const REASON = /\b(math|solve|prove|equation|calculate|logic|probability|derive|step by step|why does|trade-?off)\b|[0-9]\s*[-+*/^=]\s*[0-9]/i;
const RESEARCH = /\b(research|compare|analy[sz]e|summari[sz]e|report|strategy|plan|pros and cons|deep dive|literature)\b/i;

export function pickAssist(prompt: string, opts: { hasImage?: boolean } = {}): AssistPick {
  const q = prompt || "";
  if (opts.hasImage) {
    return { kind: "vision", label: "Chamber Vision", models: ["gemini-3.5-flash", "openai/gpt-5.4-mini"] };
  }
  if (CODE.test(q)) {
    return { kind: "code", label: "Chamber Code", models: ["openai/gpt-5.4-mini", "gemini-3.5-flash", "gemini-3.5-flash-lite"] };
  }
  if (REASON.test(q)) {
    return { kind: "reason", label: "Chamber Logic", models: ["gemini-3.5-flash", "openai/gpt-5.4-mini", "gemini-3.5-flash-lite"] };
  }
  if (RESEARCH.test(q) || q.length > 600) {
    return { kind: "research", label: "Deep Research", models: ["gemini-3.5-flash", "openai/gpt-5.4-mini", "gemini-3.5-flash-lite"] };
  }
  return { kind: "chat", label: "Chamber Fast", models: ["gemini-3.5-flash-lite", "openai/gpt-5.4-nano"] };
}
