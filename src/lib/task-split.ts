/** Local job splitter. No model call. Heavy steps are marked for Argon. */

export type TaskLane = "local" | "qai" | "argon" | "studio";

export type TaskStep = {
  id: string;
  title: string;
  lane: TaskLane;
  detail: string;
};

const HEAVY = /\b(research|analy[sz]e|compare|write a (?:long|full)|implement|refactor|debug|multi-?step|plan|strategy|report|essay|codebase)\b/i;
const PICTURE = /\b(image|picture|pic|draw|illustrat|logo|poster)\b/i;
const CLIP = /\b(video|clip|animation)\b/i;

export function splitJob(raw: string): TaskStep[] {
  const text = raw.trim();
  if (!text) return [];
  const bits = text
    .split(/\n+|(?:\s*[;•]\s*)|(?:\s+\d+[.)]\s+)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
  const parts = bits.length > 1 ? bits.slice(0, 6) : [text];
  return parts.map((part, i) => {
    const lane: TaskLane = CLIP.test(part) ? "studio" : PICTURE.test(part) ? "studio" : HEAVY.test(part) ? "argon" : "qai";
    return {
      id: `s${i + 1}`,
      title: part.slice(0, 80),
      lane,
      detail: lane === "argon" ? "Heavy. One Argon call, then stop." : lane === "studio" ? "Gemini creates media via Puter. Does not call QAI." : "Short QAI turn.",
    };
  });
}

export function studioIntent(raw: string): { kind: "image" | "video"; prompt: string } | null {
  const q = raw.trim().replace(/^astra(?:\s+6\.2)?[,:]?\s+/i, "");
  const slash = q.match(/^\/(pic|picture|image|draw|img)\b[:\s-]*(.*)$/i);
  if (slash) return { kind: "image", prompt: slash[2].trim() };
  const vslash = q.match(/^\/(video|clip|vid)\b[:\s-]*(.*)$/i);
  if (vslash) return { kind: "video", prompt: vslash[2].trim() };
  const draw = q.match(/^(?:please\s+)?(?:draw|paint|sketch|create|make|generate)\s+(?:me\s+)?(?:(?:a|an)\s+)?(?:picture|image|pic|drawing|illustration)\s*(?:of\s+)?(.*)$/i);
  if (draw) return { kind: "image", prompt: (draw[1] || "").trim() };
  const vid = q.match(/^(?:please\s+)?(?:make|create|generate|draw)\s+(?:me\s+)?(?:(?:a|an)\s+)?(?:video|clip)\s*(?:of\s+)?(.*)$/i);
  if (vid) return { kind: "video", prompt: (vid[1] || "").trim() };
  return null;
}
