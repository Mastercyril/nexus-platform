/**
 * Deep Assist routes from the live chamber pages.
 * Q Genesis Unified: https://13thchamberinc.puter.site (default)
 * Optional extra: https://chamber.puter.site (404 as of 2026-12-16)
 * Research desk: https://argon.puter.site
 * Display names stay 13th Chamber. Model ids stay internal.
 */

export type AssistKind = "chat" | "code" | "logic" | "research" | "vision" | "creative";

export type AssistPick = {
  kind: AssistKind;
  label: string;
  models: string[];
  tool?: string;
};

export const GENESIS_SOURCE = "https://13thchamberinc.puter.site";
export const CHAMBER_SOURCE = "https://chamber.puter.site";
export const ARGON_SOURCE = "https://argon.puter.site";

/** Model menu from Q Genesis Unified on 2026-12-16. */
export const GENESIS_MODELS = ["gpt-5-nano", "gpt-4o-mini", "claude-sonnet-4", "google/gemini-2.5-flash", "grok-beta"] as const;

/** Tool names from the research desk on 2026-12-16. */
export const ARGON_TOOLS = ["argon_delegate", "argon_compress", "argon_code", "argon_reason", "argon_research"] as const;

const CODE = /\b(code|function|bug|debug|refactor|compile|script|regex|sql|typescript|python|javascript|c#|c\+\+|unity|unreal|api|stack ?trace|error:)\b|```/i;
const LOGIC = /\b(math|solve|prove|equation|calculate|logic|probability|derive|quantum|qubit|qasm|step by step|why does|trade-?off)\b|[0-9]\s*[-+*/^=]\s*[0-9]/i;
const RESEARCH = /\b(research|compare|analy[sz]e|summari[sz]e|report|strategy|plan|pros and cons|deep dive|literature|web|cite|source)\b/i;
const CREATIVE = /\b(story|poem|song|fiction|imagine|character|scene|storyboard|write a)\b/i;

const LABELS: Record<AssistKind, string> = {
  chat: "Chamber Fast",
  code: "Chamber Code",
  logic: "Chamber Logic",
  research: "Chamber Research",
  vision: "Chamber Vision",
  creative: "Chamber Creative",
};

const ORDER: Record<AssistKind, string[]> = {
  chat: ["gpt-5-nano", "gpt-4o-mini", "grok-beta", "claude-sonnet-4"],
  code: ["claude-sonnet-4", "gpt-5-nano", "gpt-4o-mini", "grok-beta"],
  logic: ["claude-sonnet-4", "gpt-5-nano", "grok-beta", "gpt-4o-mini"],
  research: ["gpt-5-nano", "claude-sonnet-4", "grok-beta", "gpt-4o-mini"],
  vision: ["gpt-4o-mini", "gpt-5-nano", "claude-sonnet-4"],
  creative: ["grok-beta", "gpt-5-nano", "claude-sonnet-4", "gpt-4o-mini"],
};

const TOOL: Partial<Record<AssistKind, string>> = {
  code: "argon_code",
  logic: "argon_reason",
  research: "argon_research",
  creative: "argon_delegate",
  chat: "argon_delegate",
};

export type DeepStep = { via: "argon" } | { via: "puter"; model: string } | { via: "qai2" } | { via: "gemini" };

export function catalogSources(extra = ""): string[] {
  const sources = [GENESIS_SOURCE];
  const optional = (extra || CHAMBER_SOURCE).trim();
  if (optional && optional !== GENESIS_SOURCE) sources.push(optional);
  sources.push(ARGON_SOURCE);
  return sources;
}

/** Pull model ids and tool names out of a chamber page or its script. */
export function modelsFromSource(source: string): { models: string[]; tools: string[] } {
  const models: string[] = [];
  const tools: string[] = [];
  const option = /<option[^>]*value=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = option.exec(source))) {
    const id = match[1].trim();
    if (id && !id.startsWith("http") && !models.includes(id)) models.push(id);
  }
  for (const id of GENESIS_MODELS) {
    if (source.includes(id) && !models.includes(id)) models.push(id);
  }
  for (const tool of ARGON_TOOLS) {
    if (source.includes(tool) && !tools.includes(tool)) tools.push(tool);
  }
  return { models, tools };
}

function modelList(kind: AssistKind) {
  const out: string[] = [];
  for (const model of ORDER[kind]) {
    if (!out.includes(model)) out.push(model);
  }
  return out;
}

export function pickAssist(prompt: string, opts: { hasImage?: boolean } = {}): AssistPick {
  const q = prompt || "";
  const kind: AssistKind = opts.hasImage
    ? "vision"
    : CODE.test(q)
      ? "code"
      : RESEARCH.test(q) || q.length > 600
        ? "research"
        : LOGIC.test(q)
          ? "logic"
          : CREATIVE.test(q)
            ? "creative"
            : "chat";
  return { kind, label: LABELS[kind], models: modelList(kind), tool: TOOL[kind] };
}

/** Server order after the visitor lane: owner token models, research tool, QAI2, backup. */
export function serverDeepOrder(): Array<"puter" | "argon" | "qai2" | "gemini"> {
  return ["puter", "argon", "qai2", "gemini"];
}

export function assistSteps(prompt: string, opts: { hasImage?: boolean } = {}): { pick: AssistPick; steps: DeepStep[] } {
  const pick = pickAssist(prompt, opts);
  const steps: DeepStep[] = [
    ...pick.models.map((model) => ({ via: "puter" as const, model })),
    ...(pick.tool ? [{ via: "argon" as const }] : []),
    { via: "qai2" },
    { via: "gemini" },
  ];
  return { pick, steps };
}

export function isRejectedModel(message: string) {
  return /not found|unknown model|invalid model|no such model|does not exist|unsupported model|model.{0,40}rejected|rejected.{0,40}model|is not available/i.test(message || "");
}
