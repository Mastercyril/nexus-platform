/**
 * Deep Assist auto picker for the free browser lane.
 * Chooses a model by what the user asked, with no model call and no network.
 * Lightest model first so each visitor's free monthly allowance lasts.
 * Display names stay 13th Chamber. Model ids are internal.
 */

export type AssistKind = "chat" | "code" | "logic" | "research" | "vision";

export type AssistPick = {
  kind: AssistKind;
  /** Shown to the user. */
  label: string;
  /** Tried in order; stops at the first that answers. */
  models: string[];
};

const CODE = /\b(code|function|bug|debug|refactor|compile|script|regex|sql|typescript|python|javascript|c#|c\+\+|unity|unreal|api|stack ?trace|error:)\b|```/i;
const LOGIC = /\b(math|solve|prove|equation|calculate|logic|probability|derive|step by step|why does|trade-?off)\b|[0-9]\s*[-+*/^=]\s*[0-9]/i;
const RESEARCH = /\b(research|compare|analy[sz]e|summari[sz]e|report|strategy|plan|pros and cons|deep dive|literature)\b/i;

/**
 * Ids checked against https://api.puter.com/puterai/chat/models on 2026-12-09.
 * Short names are what the picker suggests; the qualified id is the live catalog entry
 * used when a short name is rejected.
 */
const SAFE_MODEL = "google:google/gemini-3.5-flash-lite";
const MODELS: Record<AssistKind, string[]> = {
  chat: ["gemini-3.8-flash", "google:google/gemini-3.8-flash", SAFE_MODEL],
  code: ["gpt-6.1-sol", "openai:openai/gpt-6.1-sol", "moonshotai:moonshotai/kimi-k2.7-code", SAFE_MODEL],
  logic: ["claude-opus-5", "anthropic:anthropic/claude-opus-5", "anthropic:anthropic/claude-opus-5-5", SAFE_MODEL],
  research: [SAFE_MODEL],
  vision: ["google:google/gemini-3.8-flash", "infron:deepseek/deepseek-v4-flash-vision-exp", "openrouter:qwen/qwen3-vl-8b-instruct", SAFE_MODEL],
};

function modelList(kind: AssistKind) {
  const out: string[] = [];
  for (const model of MODELS[kind]) {
    if (model && !out.includes(model)) out.push(model);
  }
  if (!out.includes(SAFE_MODEL)) out.push(SAFE_MODEL);
  return out;
}

export function pickAssist(prompt: string, opts: { hasImage?: boolean } = {}): AssistPick {
  const q = prompt || "";
  if (opts.hasImage) return { kind: "vision", label: "Chamber Vision", models: modelList("vision") };
  if (CODE.test(q)) return { kind: "code", label: "Chamber Code", models: modelList("code") };
  if (LOGIC.test(q)) return { kind: "logic", label: "Chamber Logic", models: modelList("logic") };
  if (RESEARCH.test(q) || q.length > 600) return { kind: "research", label: "Deep Research", models: modelList("research") };
  return { kind: "chat", label: "Chamber Fast", models: modelList("chat") };
}

export type DeepStep =
  | { via: "argon" }
  | { via: "puter"; model: string }
  | { via: "qai2" }
  | { via: "gemini" };

/** Server deep mode: Argon MCP, then QAI2, then Gemini. */
export function serverDeepOrder(): Array<"argon" | "qai2" | "gemini"> {
  return ["argon", "qai2", "gemini"];
}

/**
 * Research starts at Argon. Other Deep Assist tasks try the browser models first,
 * then the same QAI2 → Gemini backup.
 */
export function assistSteps(prompt: string, opts: { hasImage?: boolean } = {}): { pick: AssistPick; steps: DeepStep[] } {
  const pick = pickAssist(prompt, opts);
  if (pick.kind === "research") {
    return { pick, steps: [{ via: "argon" }, { via: "qai2" }, { via: "gemini" }] };
  }
  return {
    pick,
    steps: [...pick.models.map((model) => ({ via: "puter" as const, model })), { via: "qai2" }, { via: "gemini" }],
  };
}

/** True when the host rejected the model id and another id should be tried. */
export function isRejectedModel(message: string) {
  return /not found|unknown model|invalid model|no such model|does not exist|unsupported model|model.{0,40}rejected|rejected.{0,40}model|is not available/i.test(message || "");
}
