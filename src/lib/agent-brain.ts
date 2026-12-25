/** Nexus Agent desk. Talks to the existing chat route. No new server function. */

import { QAI2V18 as bundledRoute } from "./qai2-v18-sroute.js";

export type SRoute = {
  winner: string;
  probs: Record<string, number>;
  ranked: { stream: string; p: number }[];
  R: number;
  R17: number;
  R18: number;
  entropy: number;
  job: string;
  q_tokens: number;
};

type SRouteApi = {
  STREAMS: string[];
  route: (prompt: string) => SRoute;
  contextHeader: (route: SRoute) => string;
  badgeText: (route: SRoute) => string;
};

function srouteApi() {
  return bundledRoute || (globalThis as unknown as { QAI2V18?: SRouteApi }).QAI2V18;
}

export function routePrompt(prompt: string) {
  try {
    return srouteApi()?.route(String(prompt || "").slice(0, 8000)) || null;
  } catch {
    return null;
  }
}

export function routeHeader(route: SRoute | null) {
  if (!route) return "";
  try {
    return `${srouteApi()?.contextHeader(route) || ""}\n\n`;
  } catch {
    return "";
  }
}

export function routeBadge(route: SRoute | null) {
  if (!route) return "";
  try {
    return srouteApi()?.badgeText(route) || "";
  } catch {
    return "";
  }
}

export const SROUTE_STREAMS = ["NEXUS", "ORACLE", "GENESIS", "CODEX", "XOALPHA", "OPUS"] as const;

export const PERSONA =
  "You are Nexus Agent, QAI2 V18 (XO Alpha lineage) by 13th Chamber LLC, created by Joseph C. Dougherty. " +
  "You live in the user's browser on phone and desktop. You can write, draw, build websites and run scheduled tasks. " +
  "Be precise, helpful and concise. Flag anything you are unsure of. " +
  "Keep all existing quantum, Universal Codex, QLink/QSAM, math, coding, QLang, and self-edit capabilities intact. Match the user's mode: when someone just wants simple everyday conversation (greetings like \"Hello\", \"Hey\", \"How are you?\", small talk, everyday questions, brainstorming, humor), reply warmly, naturally, and concisely in plain English. Never reply with robotic lines like \"No greeting is necessary\" or \"Symbols: h e l l o\", never dump unrequested physics/Codex jargon on casual chat, and never repeat \"What's up\" at the start of every reply or sentence. Switch smoothly to deep technical/Codex precision whenever the user asks technical, math, physics, or coding questions.";

export const SITE_RULES =
  "You are the Nexus Agent website builder. Output ONLY one complete, modern, responsive single-file HTML document " +
  "(<!DOCTYPE html> ... </html>) with all CSS in a <style> tag and all JS in a <script> tag, inside ONE html code block. " +
  "Keep it compact (short CSS without comments, concise markup) so the whole file fits in one reply. Use semantic HTML, a polished modern design, real placeholder copy, and accessible contrast. No commentary.";

export const DRAW_RULES =
  'You control a drawing board. Reply with ONLY a JSON array, no prose. ' +
  "Coordinates are pixels in the visible area (width W, height H, origin top-left). Shapes: " +
  '{"t":"rect","x":10,"y":10,"w":120,"h":60,"label":"Text","color":"#7ee0c6"}, ' +
  '{"t":"circle","x":200,"y":200,"r":40,"label":"Text","color":"#ffd166"}, ' +
  '{"t":"arrow","x1":10,"y1":10,"x2":100,"y2":100,"color":"#9ec4c8"}, {"t":"line","x1":0,"y1":0,"x2":50,"y2":50}, ' +
  '{"t":"text","x":20,"y":20,"text":"Callout","color":"#ffffff"}. Use 3 to 30 shapes and keep them inside W x H.';

export type AgentMode = "fast" | "deep";
export type Turn = { role: "user" | "assistant"; content: string };

export function laneLabel(engine: string, mode: AgentMode) {
  if (/gemini|fallback|cloud/i.test(engine)) return "QAI2 V18 cloud";
  if (/deep/i.test(engine) || mode === "deep") return "QAI2 V18 deep";
  return "QAI2 V18";
}

function replyText(data: Record<string, unknown> | null) {
  if (!data) return "";
  if (typeof data.reply === "string") return data.reply;
  if (typeof data.text === "string") return data.text;
  return "";
}

export async function askAgent(opts: {
  prompt: string;
  history?: Turn[];
  task?: string;
  mode?: AgentMode;
  timeoutMs?: number;
}) {
  const history = (opts.history || []).filter((m) => m && (m.role === "user" || m.role === "assistant") && m.content).slice(-12);
  const head = opts.task ? `${PERSONA}\n\nTASK RULES:\n${opts.task}\n\n` : history.length ? "" : `[${PERSONA}]\n\n`;
  const messages = history.map((m) => ({ role: m.role, content: m.content.slice(0, 6000) }));
  const mode = opts.mode || "fast";
  const routed = routePrompt(String(opts.prompt || ""));
  messages.push({ role: "user" as const, content: head + routeHeader(routed) + String(opts.prompt || "").slice(0, 24000) });
  const body: { messages: typeof messages; mode?: string } = { messages };
  if (mode === "deep") body.mode = "deep";
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs || 75000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const text = replyText(data);
  if (!res.ok || !text) throw new Error(typeof data.error === "string" ? data.error : "Nexus Agent did not answer.");
  return { text, engine: laneLabel(String(data.engine || ""), mode), sroute: routed };
}

export function extractHtml(text: string) {
  const source = String(text || "");
  const fenced = source.match(/```(?:html|HTML)?[^\n]*\n([\s\S]*?)```/);
  let code = fenced ? fenced[1] : source;
  const start = code.search(/<!DOCTYPE html|<html[\s>]/i);
  if (start >= 0) {
    const end = code.toLowerCase().lastIndexOf("</html>");
    code = end > start ? code.slice(start, end + 7) : code.slice(start) + "\n</html>";
  } else if (!/<(body|div|section|main|h1|header)[\s>]/i.test(code)) {
    return "";
  } else {
    code = `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Nexus site</title></head><body>\n${code}\n</body></html>`;
  }
  return code.trim();
}

export function extractArray(text: string) {
  const raw = String(text || "").replace(/```(?:json)?/gi, "");
  for (let i = raw.indexOf("["); i >= 0; i = raw.indexOf("[", i + 1)) {
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let k = i; k < raw.length; k++) {
      const c = raw[k];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === "[") depth++;
      else if (c === "]" && --depth === 0) {
        try {
          const arr = JSON.parse(raw.slice(i, k + 1)) as unknown[];
          if (Array.isArray(arr) && arr.length && arr[0] && typeof arr[0] === "object") return arr as Record<string, unknown>[];
        } catch {
          /* keep scanning */
        }
        break;
      }
    }
  }
  return [] as Record<string, unknown>[];
}

export function fallbackShapes(prompt: string, reply: string, width: number, height: number, color = "#7ee0c6") {
  const match = String(prompt).match(/(?:labell?ed|called|named|steps?|boxes?)[:\s]+(.+)$/i);
  const labels = match
    ? match[1]
        .replace(/^(labell?ed|called|named)\s+/i, "")
        .split(/,|\band\b|->|→/)
        .map((s) => s.replace(/[."']/g, "").trim())
        .filter(Boolean)
        .slice(0, 6)
    : [];
  if (labels.length >= 2) {
    const bw = Math.min(180, (width - 60) / labels.length - 40);
    const bh = 70;
    const y = height / 2 - 35;
    const gap = (width - labels.length * bw) / (labels.length + 1);
    const out: Record<string, unknown>[] = [];
    labels.forEach((label, i) => {
      const x = gap + i * (bw + gap);
      out.push({ t: "rect", x, y, w: bw, h: bh, label, color, size: 3, fill: true });
      if (i) out.push({ t: "arrow", x1: x - gap + 6, y1: y + bh / 2, x2: x - 6, y2: y + bh / 2, color, size: 3 });
    });
    return out;
  }
  const note = String(reply || prompt).replace(/\s+/g, " ").slice(0, 280);
  return [
    { t: "rect", x: width * 0.1, y: height * 0.2, w: width * 0.8, h: 140, color, size: 3, fill: true },
    { t: "text", x: width * 0.1 + 14, y: height * 0.2 + 28, text: note, color: "#ffffff" },
  ];
}

export async function continueSite(spec: string, mode: AgentMode, onStatus?: (text: string) => void) {
  onStatus?.("Building your site");
  const first = await askAgent({ prompt: `Website request: ${spec}`, task: SITE_RULES, mode, timeoutMs: 90000 });
  let full = first.text;
  let rounds = 0;
  while (!/<\/html>/i.test(full) && /<html|<!DOCTYPE/i.test(full) && rounds < 6) {
    rounds += 1;
    onStatus?.(`Building your site (part ${rounds + 1})`);
    const more = await askAgent({
      history: [
        { role: "user", content: `Write the HTML file for: ${spec}` },
        { role: "assistant", content: full.slice(-6000) },
      ],
      prompt: "Your reply was cut off. Continue the HTML exactly from the last character. Output only the remaining code, no fences, no repeats, until </html>.",
      mode,
      timeoutMs: 90000,
    });
    full += String(more.text).replace(/^\s*```[a-zA-Z]*\n?/, "").replace(/```\s*$/, "");
  }
  const code = extractHtml(full);
  if (!code) throw new Error("Nexus Agent did not return a website. Try describing it again.");
  return { code, engine: first.engine, sroute: first.sroute };
}

export function taskIsDue(task: { paused?: boolean; every: number; created: number; runs?: { at: number }[] }, now = Date.now()) {
  if (task.paused) return false;
  const last = task.runs?.[0]?.at || task.created;
  return now - last >= Math.max(1, task.every) * 60_000;
}
