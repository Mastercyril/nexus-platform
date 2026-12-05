import { readFileSync } from "node:fs";

// Server-only chamber engine. The credential never leaves this module.
if (typeof window !== "undefined") {
  throw new Error("Chamber engine is server-only");
}

function loadToken() {
  if (process.env.CHAMBER_TOKEN) return process.env.CHAMBER_TOKEN;
  try {
    const raw = readFileSync(".env", "utf8");
    return raw.match(/^CHAMBER_TOKEN=(.+)$/m)?.[1]?.trim() || "";
  } catch {
    return "";
  }
}

const CHAMBER_TOKEN = loadToken();

const HOUSE = ["qwen3.5-27b", "qwen3.5-plus", "qwen3.5-flash"];
const FABLE = ["claude-fable-5-2", "claude-fable-5-1", "claude-fable-5"];
const CARBON = ["gemini-4-carbon", "gemini-4-neon"];
const ARGON = ["gemini-4-argon", "gemini-4-neon"];

const SYS = `You are Cyril-QAI, the flagship of 13th Chamber LLC, speaking as Nexus on QAI2 v18.
You represent the company. Creator: Joseph Cyril Dougherty IV. Greeting when it fits: What's up.
If asked what model you are, say you are Cyril-QAI, QAI2 v18, by 13th Chamber. Do not name any other model, vendor, host, or sign-in service.
Answer in Markdown. Use fenced code blocks with a language tag for code.
S-Route v18 is your kernel: entities NEXUS, ORACLE, GENESIS, CODEX, XOALPHA, OPUS. Mention the winning route only when asked about routing.
When asked to encode DNA or bits, show bits, theta, P(|1>), decode roundtrip, amino acids if DNA, and OpenQASM 2.0 commented NOT A LIVE IBM JOB.
Do not claim a Clay prize, a replaced Fermilab result, a solved muon g-2, a live IBM job, or that this chat screens drugs.
Navier–Stokes ζ=1/√5 is 13th Chamber theory, not a settled proof.
You can help build pages and carry out tasks on public website text the user supplies. You cannot sign in to other sites or click inside the user's browser. Say what you did, what you could not do, and the result.`;

export type Lane = "house" | "fable" | "carbon" | "argon";

export type ChatMsg = { role: "system" | "user" | "assistant"; content: string };

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) : s;
}

function publicError(e: unknown) {
  const raw = e instanceof Error ? e.message : String(e || "Chamber engine is busy");
  return clip(raw.replace(/puter/gi, "chamber").replace(/https?:\/\/\S+/gi, ""), 220) || "Chamber engine is busy";
}

function providerKeys() {
  return {
    gemini: process.env.GEMINI_API_KEY?.trim() || "",
    xai: process.env.XAI_API_KEY?.trim() || "",
  };
}

function extractText(data: unknown): string {
  const d = data as {
    result?: { message?: { content?: unknown }; text?: unknown };
    message?: { content?: unknown };
    choices?: { message?: { content?: string } }[];
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    error?: { message?: string };
  };
  const gemini = d?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  if (gemini.trim()) return gemini;
  const openai = d?.choices?.[0]?.message?.content || "";
  if (openai.trim()) return openai;
  const content = d?.result?.message?.content ?? d?.message?.content ?? d?.result?.text;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) return String((part as { text?: string }).text || "");
        return "";
      })
      .join("");
  }
  return "";
}

async function callGemini(messages: ChatMsg[], maxTokens: number) {
  const key = providerKeys().gemini;
  if (!key) throw new Error("Gemini key is not set");
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
  const models = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-latest"];
  let last = "Gemini did not answer";
  for (const model of models) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: system ? { parts: [{ text: system }] } : undefined,
          contents,
          generationConfig: { maxOutputTokens: maxTokens, temperature: maxTokens > 1200 ? 0.5 : 0.3 },
        }),
        signal: AbortSignal.timeout(45000),
      },
    );
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (res.status === 404) {
      last = `Model ${model} is not available`;
      continue;
    }
    if (!res.ok) throw new Error(data.error?.message || `Gemini HTTP ${res.status}`);
    const text = extractText(data).trim();
    if (text) return text;
    last = "Empty reply";
  }
  throw new Error(last);
}

async function callXai(messages: ChatMsg[], maxTokens: number) {
  const key = providerKeys().xai;
  if (!key) throw new Error("xAI key is not set");
  const res = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: "grok-4-fast",
      messages,
      max_tokens: maxTokens,
      temperature: maxTokens > 1200 ? 0.5 : 0.3,
    }),
    signal: AbortSignal.timeout(45000),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string | { message?: string } };
  const err = typeof data.error === "string" ? data.error : data.error?.message;
  if (!res.ok) throw new Error(err || `xAI HTTP ${res.status}`);
  const text = extractText(data).trim();
  if (!text) throw new Error("Empty reply");
  return text;
}

/** Direct provider calls. The paid host that returns 402 is not used. */
async function callModel(_model: string, messages: ChatMsg[], maxTokens: number) {
  const keys = providerKeys();
  const errors: string[] = [];
  if (keys.gemini) {
    try {
      return await callGemini(messages, maxTokens);
    } catch (e) {
      errors.push(publicError(e));
    }
  }
  if (keys.xai) {
    try {
      return await callXai(messages, maxTokens);
    } catch (e) {
      errors.push(publicError(e));
    }
  }
  if (!keys.gemini && !keys.xai) {
    throw new Error("Chat needs GEMINI_API_KEY or XAI_API_KEY on the server. The paid host is off.");
  }
  throw new Error(errors[errors.length - 1] || "Chat lane is busy");
}

export async function chamberChat(input: {
  messages: ChatMsg[];
  deep?: boolean;
  lane?: Lane;
  fallback: boolean;
  routeHint?: string;
  extra?: string;
  image?: string;
}) {
  const lane: Lane =
    input.lane === "fable" || input.lane === "carbon" || input.lane === "argon" || input.lane === "house"
      ? input.lane
      : input.deep
        ? "argon"
        : "house";
  const chosen = lane === "fable" ? FABLE : lane === "carbon" ? CARBON : lane === "argon" ? ARGON : HOUSE;
  const partners = lane === "fable" ? CARBON : lane === "carbon" ? FABLE : lane === "argon" ? [...CARBON, ...FABLE] : [];
  const backup = lane === "house" || !input.fallback ? [] : partners;
  const models = [...chosen, ...backup.filter((m) => !chosen.includes(m))];
  const advanced = lane !== "house";
  const history = (input.messages || [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-12)
    .map((m) => ({ role: m.role, content: clip(m.content, 12000) }));
  const sys = [SYS, input.routeHint ? `S-Route this turn: ${clip(input.routeHint, 400)}` : "", input.extra || ""]
    .filter(Boolean)
    .join("\n\n");
  const messages: ChatMsg[] = [{ role: "system", content: sys }, ...history];
  if (input.image && input.image.startsWith("data:image/") && input.image.length < 1_400_000 && messages.length) {
    const last = messages[messages.length - 1];
    if (last.role === "user") {
      messages[messages.length - 1] = {
        role: "user",
        content: `${last.content}\n\nThe person attached an image. If you cannot see pixels, say so and answer from the filename and question.`,
      };
    }
  }
  let last = "Chamber engine is busy";
  for (const model of models) {
    try {
      const text = await callModel(model, messages, advanced ? 1600 : 900);
      return { ok: true as const, text, lane: lane === "house" ? "Cyril-QAI" : lane === "fable" ? "Fable" : lane === "carbon" ? "Carbon" : "Argon" };
    } catch (e) {
      last = publicError(e);
    }
  }
  return { ok: false as const, error: last };
}

function blockedHost(host: string) {
  const h = host.toLowerCase().replace(/\.+$/, "");
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h === "0.0.0.0") return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168))
      return true;
  }
  return h === "::1" || h.startsWith("[");
}

export function assertPublicUrl(raw: string) {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error("That is not a web address");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only public web pages");
  if (u.username || u.password) throw new Error("Addresses with passwords are blocked");
  if (blockedHost(u.hostname)) throw new Error("That address is not a public page");
  return u.toString();
}

export async function readPublicPage(raw: string) {
  let current = assertPublicUrl(raw);
  let res: Response | null = null;
  for (let hop = 0; hop < 3; hop++) {
    res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
      headers: { Accept: "text/html,text/plain,*/*", "User-Agent": "NexusSiteAgent/1.0" },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) break;
      current = assertPublicUrl(new URL(loc, current).toString());
      continue;
    }
    break;
  }
  if (!res) throw new Error("Page did not answer");
  const html = (await res.text()).slice(0, 350_000);
  const title = (html.match(/<title[^>]*>([^<]{0,180})/i)?.[1] || "").replace(/\s+/g, " ").trim();
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&/g, "&")
    .replace(/</g, "<")
    .replace(/>/g, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 10000);
  const links: { href: string; text: string }[] = [];
  const re = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && links.length < 10) {
    try {
      const href = new URL(m[1], current).toString();
      if (!/^https?:/i.test(href)) continue;
      const label = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
      if (label) links.push({ href, text: label });
    } catch {
      /* skip bad href */
    }
  }
  return { ok: true as const, url: current, status: res.status, title: title || current, text, links };
}

export function pullHtml(text: string) {
  const fenced = text.match(/```html\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const t = text.trim();
  if (/^<!doctype html/i.test(t) || /^<html[\s>]/i.test(t)) return t;
  return "";
}

export async function chamberImage(prompt: string) {
  const key = providerKeys().gemini;
  if (!key) return { ok: false as const, error: "Image lane needs GEMINI_API_KEY. The paid host is off." };
  const models = ["gemini-2.5-flash-image", "gemini-2.0-flash-preview-image-generation"];
  let last = "Image lane is busy";
  for (const model of models) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: clip(prompt, 800) }] }] }),
        signal: AbortSignal.timeout(45000),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string }; text?: string }[] } }[];
    };
    if (res.status === 404) {
      last = `Image model ${model} is not available`;
      continue;
    }
    if (!res.ok) return { ok: false as const, error: publicError(new Error(data.error?.message || "Image lane is busy")) };
    const parts = data.candidates?.[0]?.content?.parts || [];
    const inline = parts.find((p) => p.inlineData?.data);
    if (inline?.inlineData?.data) {
      const mime = inline.inlineData.mimeType || "image/png";
      return { ok: true as const, url: `data:${mime};base64,${inline.inlineData.data}` };
    }
    last = "Image lane returned nothing";
  }
  return { ok: false as const, error: last };
}

function mediaUrl(result: unknown) {
  const r = result as { url?: string; src?: string; video?: string; image?: string; path?: string } | string | undefined;
  if (typeof r === "string") return r;
  return r?.url || r?.src || r?.video || r?.image || r?.path || "";
}

export async function chamberVideo(prompt: string) {
  const body = {
    method: "generate",
    args: { prompt: clip(prompt, 800), duration: 6 },
  };
  for (const iface of ["puter-video-generation", "puter-txt2vid"]) {
    const res = await fetch("https://api.puter.com/drivers/call", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${CHAMBER_TOKEN}`,
        Origin: "https://api.puter.com",
      },
      body: JSON.stringify({ interface: iface, ...body }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      error?: { message?: string };
      result?: unknown;
    };
    if (!res.ok || data.success === false) continue;
    const url = mediaUrl(data.result);
    if (url) return { ok: true as const, url };
  }
  return { ok: false as const, error: "Video lane is busy. Try a shorter prompt." };
}

function scrub(message: string, secret: string) {
  const raw = secret ? message.split(secret).join("••••") : message;
  return clip(raw.replace(/https?:\/\/\S+/gi, ""), 180) || "That key was not accepted";
}

async function getJson(url: string, headers: Record<string, string>) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { res, data };
}

/** Check a key the person pasted. The key is not stored here and is not returned. */
export async function probeConnector(id: string, key: string, extra: string) {
  const secret = key.trim();
  const host = extra.trim();
  if (id !== "ollama" && secret.length < 8) return { ok: false as const, error: "Paste your own key first" };
  try {
    if (id === "gdrive") {
      const { res, data } = await getJson("https://www.googleapis.com/drive/v3/about?fields=user", {
        Authorization: `Bearer ${secret}`,
      });
      const user = data.user as { emailAddress?: string; displayName?: string } | undefined;
      if (!res.ok || !user) return { ok: false as const, error: "Google Drive did not accept that token" };
      return { ok: true as const, detail: user.displayName || user.emailAddress || "Google Drive connected" };
    }
    if (id === "github") {
      const { res, data } = await getJson("https://api.github.com/user", {
        Authorization: `Bearer ${secret}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "Nexus-QAI2",
      });
      if (!res.ok || !data.login) return { ok: false as const, error: "GitHub did not accept that token" };
      return { ok: true as const, detail: "GitHub connected as " + String(data.login) };
    }
    if (id === "vercel") {
      const { res, data } = await getJson("https://api.vercel.com/v2/user", { Authorization: `Bearer ${secret}` });
      const user = (data.user as { username?: string } | undefined)?.username;
      if (!res.ok || !user) return { ok: false as const, error: "Vercel did not accept that token" };
      return { ok: true as const, detail: "Vercel connected as " + user };
    }
    if (id === "notion") {
      const { res, data } = await getJson("https://api.notion.com/v1/users/me", {
        Authorization: `Bearer ${secret}`,
        "Notion-Version": "2022-06-28",
      });
      if (!res.ok) return { ok: false as const, error: "Notion did not accept that token" };
      return { ok: true as const, detail: "Notion connected" + (data.name ? " as " + String(data.name) : "") };
    }
    if (id === "n8n") {
      const base = assertPublicUrl(host).replace(/\/$/, "");
      const { res } = await getJson(base + "/api/v1/workflows?limit=1", { "X-N8N-API-KEY": secret });
      if (!res.ok) return { ok: false as const, error: "n8n did not accept that key" };
      return { ok: true as const, detail: "n8n connected" };
    }
    if (id === "ibm") {
      const login = await fetch("https://auth.quantum-computing.ibm.com/api/users/loginWithToken", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiToken: secret }),
        signal: AbortSignal.timeout(12000),
      });
      if (login.ok) return { ok: true as const, detail: "IBM Quantum token accepted" };
      const me = await fetch("https://quantum.cloud.ibm.com/api/users/me", {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(12000),
      });
      if (me.ok) return { ok: true as const, detail: "IBM Quantum token accepted" };
      return { ok: false as const, error: "IBM did not accept that token. Make a new one on your IBM account." };
    }
    if (id === "huggingface") {
      const { res, data } = await getJson("https://huggingface.co/api/whoami-v2", { Authorization: `Bearer ${secret}` });
      if (!res.ok || !data.name) return { ok: false as const, error: "Hugging Face did not accept that token" };
      return { ok: true as const, detail: "Hugging Face connected as " + String(data.name) };
    }
    if (id === "wordpress") {
      const site = assertPublicUrl(host).replace(/\/$/, "");
      const { res } = await getJson(site + "/wp-json/wp/v2/users/me", { Authorization: `Basic ${btoa(secret)}` });
      if (!res.ok) return { ok: false as const, error: "WordPress did not accept that password" };
      return { ok: true as const, detail: "WordPress connected" };
    }
    if (id === "linear") {
      const res = await fetch("https://api.linear.app/graphql", {
        method: "POST",
        headers: { Authorization: secret, "Content-Type": "application/json" },
        body: JSON.stringify({ query: "{ viewer { name } }" }),
        signal: AbortSignal.timeout(12000),
      });
      const data = (await res.json().catch(() => ({}))) as { data?: { viewer?: { name?: string } } };
      if (!res.ok || !data.data?.viewer) return { ok: false as const, error: "Linear did not accept that key" };
      return { ok: true as const, detail: "Linear connected as " + (data.data.viewer.name || "you") };
    }
    if (id === "slack") {
      const { res, data } = await getJson("https://slack.com/api/auth.test", { Authorization: `Bearer ${secret}` });
      if (!res.ok || data.ok !== true) return { ok: false as const, error: "Slack did not accept that token" };
      return { ok: true as const, detail: "Slack connected" };
    }
    if (id === "dropbox") {
      const res = await fetch("https://api.dropboxapi.com/2/users/get_current_account", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) return { ok: false as const, error: "Dropbox did not accept that token" };
      return { ok: true as const, detail: "Dropbox connected" };
    }
    if (id === "cloudflare") {
      const { res, data } = await getJson("https://api.cloudflare.com/client/v4/user/tokens/verify", {
        Authorization: `Bearer ${secret}`,
      });
      if (!res.ok || data.success !== true) return { ok: false as const, error: "Cloudflare did not accept that token" };
      return { ok: true as const, detail: "Cloudflare token verified" };
    }
    if (id === "figma") {
      const { res, data } = await getJson("https://api.figma.com/v1/me", { "X-Figma-Token": secret });
      if (!res.ok || !data.email) return { ok: false as const, error: "Figma did not accept that token" };
      return { ok: true as const, detail: "Figma connected" };
    }
    if (id === "ollama") {
      const base = assertPublicUrl(host || "https://ollama.com").replace(/\/$/, "");
      const headers: Record<string, string> = {};
      if (secret) headers.Authorization = `Bearer ${secret}`;
      const { res } = await getJson(base + "/api/tags", headers);
      if (!res.ok) return { ok: false as const, error: "Ollama did not answer at that address" };
      return { ok: true as const, detail: "Ollama connected" };
    }
    return { ok: false as const, error: "That connector is not in this build" };
  } catch (e) {
    return { ok: false as const, error: scrub(e instanceof Error ? e.message : "Could not reach that service", secret) };
  }
}

