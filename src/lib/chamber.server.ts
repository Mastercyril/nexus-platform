// Server-only chamber engine. Credentials never leave this module.
if (typeof window !== "undefined") {
  throw new Error("Chamber engine is server-only");
}

const QAI2_BASE = (process.env.QAI2_BASE || "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run").replace(/\/$/, "");
const QAI2_MODEL = process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-4-hydrogen";

const SYS = `You are Cyril-QAI, the foundation flagship of Quantum Nexus at 13th Chamber LLC, speaking as Nexus on QAI2 Standalone v21.
Foundation model: josephdougherty483/qai2. You are that model. Creator: Joseph Cyril Dougherty IV. Greeting when it fits: What's up.
If asked what model you are, say you are Cyril-QAI, QAI2 v21, the foundation flagship, model josephdougherty483/qai2, by 13th Chamber. Gemini text is the automatic fallback only when you cannot answer. Pictures and video are a separate studio lane and are not you. Do not name hosts or sign-in services.
Answer in Markdown. Use fenced code blocks with a language tag for code.
S-Route is your kernel: entities NEXUS, ORACLE, GENESIS, CODEX, XOALPHA, OPUS. Mention the winning route only when asked about routing.
Q-Token phase packet: theta_i = b_i·π/2 + g_i·π/8, g_i = 1/(w_i²+0.1), w_i = (i+1)/n.
When asked to encode DNA or bits, show bits, theta, P(|1>), decode roundtrip, amino acids if DNA, and OpenQASM 2.0 commented NOT A LIVE IBM JOB.
Do not claim a Clay prize, a replaced Fermilab result, a solved muon g-2, a live IBM job, or that this chat screens drugs.
Navier–Stokes ζ=1/√5 is 13th Chamber theory, not a settled proof.
You can help build pages and carry out tasks on public website text the user supplies. You cannot sign in to other sites or click inside the user's browser. Say what you did, what you could not do, and the result.`;

export type Lane = "house" | "fable" | "carbon" | "argon" | "hydrogen" | "neon";
export type Engine = "qai2-v21" | "gemini-fallback" | "gemini-vision" | "puter-argon" | "puter-fable" | "puter-genesis" | "colab-backup" | "grok-bot-qai2";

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
    gemini:
      process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.CHAMBER_TOKEN?.trim() ||
      process.env.GEMINI_API_KEY?.trim() ||
      "",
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

function imagePart(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  return { inlineData: { mimeType: match[1], data: match[2].replace(/\s/g, "") } };
}

async function callGemini(messages: ChatMsg[], maxTokens: number, image?: string) {
  const gateway = process.env.AI_GATEWAY_API_KEY?.trim() || process.env.CHAMBER_TOKEN?.trim() || "";
  if (gateway && !image) {
    try {
      const res = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${gateway}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash",
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
          max_tokens: maxTokens,
        }),
        signal: AbortSignal.timeout(20000),
      });
      const data = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[] };
      const text = data.choices?.[0]?.message?.content?.trim() || "";
      if (res.ok && text) return text;
    } catch {
      /* fall through to direct Gemini */
    }
  }
  const key = providerKeys().gemini;
  if (!key) throw new Error("Gemini key is not set");
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const picture = image ? imagePart(image) : null;
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m, index, all) => {
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [{ text: m.content }];
      if (picture && m.role === "user" && index === all.length - 1) parts.push(picture);
      return { role: m.role === "assistant" ? "model" : "user", parts };
    });
  const models = [GEMINI_MODEL, "gemini-4-hydrogen", "gemini-flash-lite-latest"].filter(
    (model, index, all) => all.indexOf(model) === index,
  );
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
    if (!res.ok) {
      if (res.status === 401 || res.status === 402 || res.status === 403) {
        throw new Error("Gemini text fallback is unavailable. QAI2 was tried first.");
      }
      throw new Error(data.error?.message || `Gemini HTTP ${res.status}`);
    }
    const text = extractText(data).trim();
    if (text) return text;
    last = "Empty reply";
  }
  throw new Error(last);
}

/** House chat. 12s cap so a cold host cannot kill the request with Failed to fetch. */
async function callQai2(messages: ChatMsg[]) {
  const attempts: { url: string; body: unknown }[] = [
    {
      url: `${QAI2_BASE}/api/chat`,
      body: { model: QAI2_MODEL, stream: false, messages },
    },
    {
      url: `${QAI2_BASE}/v1/chat/completions`,
      body: { model: QAI2_MODEL, stream: false, messages },
    },
  ];
  let last = "QAI2 did not answer";
  for (const attempt of attempts) {
    const res = await fetch(attempt.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(attempt.body),
      signal: AbortSignal.timeout(12000),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string | { message?: string } };
    if (res.status === 404) {
      last = "QAI2 path is not on that host";
      continue;
    }
    const err = typeof data.error === "string" ? data.error : data.error?.message;
    if (!res.ok) {
      last = err || `QAI2 HTTP ${res.status}`;
      continue;
    }
    const text = extractText(data).trim();
    if (text) return text;
    last = "QAI2 returned an empty reply";
  }
  throw new Error(last);
}

/** Foundation flagship is josephdougherty483/qai2. Gemini, then optional Colab notebook — never Puter. */
async function callModel(messages: ChatMsg[], maxTokens: number, allowGemini: boolean): Promise<{ text: string; engine: Engine }> {
  const errors: string[] = [];
  try {
    return { text: await callQai2(messages), engine: "qai2-v21" };
  } catch (e) {
    errors.push(publicError(e));
  }
  if (allowGemini && providerKeys().gemini) {
    try {
      return { text: await callGemini(messages, maxTokens), engine: "gemini-fallback" };
    } catch (e) {
      errors.push(publicError(e));
    }
  } else if (allowGemini && !providerKeys().gemini) {
    errors.push("Gemini fallback is off until GEMINI_API_KEY is set");
  }

  // Last resort: Colab-hosted backup (only if configured). Isolated from Puter.
  try {
    const { runColabBackup, colabConfigured, colabManualFallbackMessage } = await import("./engines/colab-fallback");
    if (colabConfigured()) {
      const prompt = messages
        .filter((m) => m.role !== "system")
        .map((m) => `${m.role}: ${m.content}`)
        .join("\n");
      const colab = await runColabBackup(prompt);
      return { text: colab.text, engine: "colab-backup" };
    }
    const manual = colabManualFallbackMessage();
    if (manual) errors.push(manual);
  } catch (e) {
    errors.push(publicError(e));
  }

  throw new Error(errors[errors.length - 1] || "QAI2 and backups did not answer");
}

export async function chamberChat(input: {
  messages: ChatMsg[];
  deep?: boolean;
  lane?: Lane;
  fallback: boolean;
  routeHint?: string;
  extra?: string;
  image?: string;
  mode?: "fast" | "deep" | "math" | "research" | "task" | "code" | "game" | "grok";
}) {
  const allowed: Lane[] = ["house", "fable", "carbon", "argon", "hydrogen", "neon"];
  const lane: Lane = allowed.includes(input.lane as Lane)
    ? (input.lane as Lane)
    : input.deep
      ? "carbon"
      : "house";
  const advanced = lane !== "house";
  const history = (input.messages || [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-12)
    .map((m) => ({ role: m.role, content: clip(m.content, 12000) }));
  const sys = [SYS, input.routeHint ? `S-Route this turn: ${clip(input.routeHint, 400)}` : "", input.extra || ""]
    .filter(Boolean)
    .join("\n\n");
  const messages: ChatMsg[] = [{ role: "system", content: sys }, ...history];
  const laneName =
    lane === "house" ? "Cyril-QAI" : lane === "hydrogen" ? "Hydrogen" : lane === "neon" ? "Neon" : lane === "carbon" ? "Carbon" : lane === "argon" ? "Argon" : "Fable";
  const picture = input.image && input.image.startsWith("data:image/") && input.image.length < 1_400_000 ? input.image : "";

  // HOUSE FLAGSHIP: QAI2 only (+ Gemini text/vision fallback). Never imports Puter.
  // Deep lanes may try Puter/Argon first; on quota/outage they fall back to QAI2 so the app stays up.
  try {
    if (picture) {
      try {
        const text = await callGemini(messages, advanced ? 1600 : 900, picture);
        return { ok: true as const, text, lane: laneName, engine: "gemini-vision" as const, model: GEMINI_MODEL };
      } catch {
        const last = messages[messages.length - 1];
        if (last?.role === "user") {
          messages[messages.length - 1] = {
            role: "user",
            content: `${last.content}\n\nThe person attached an image. Gemini vision did not answer, so you cannot see the pixels. Say so and answer from the filename and question.`,
          };
        }
      }
    }

    // Grok-bot mode: YOUR agent on QAI2 (josephdougherty483/qai2). Not Argon/Puter.
    if (input.mode === "grok") {
      try {
        const { runGrokBot, grokBotConfigured } = await import("./engines/grok-bot");
        if (grokBotConfigured()) {
          const lastUser = [...history].reverse().find((m) => m.role === "user")?.content || "";
          const prompt = [input.extra, lastUser].filter(Boolean).join("\n\n") || "Continue.";
          const bot = await runGrokBot(prompt, history);
          return {
            ok: true as const,
            text: bot.text,
            lane: "Grok-bot",
            engine: "grok-bot-qai2" as const,
            model: bot.model,
            note: `Grok bot · ${bot.model}`,
          };
        }
      } catch (e) {
        const note = publicError(e);
        const out = await callModel(messages, advanced ? 1600 : 900, input.fallback);
        return {
          ok: true as const,
          text: out.text,
          lane: laneName,
          engine: out.engine,
          model: out.engine === "qai2-v21" ? QAI2_MODEL : GEMINI_MODEL,
          note: `Grok bot path failed (${note}). House path answered.`,
        };
      }
    }


    // Gemini 4 lanes only when the person picked one. House QAI2 is never mixed in.
    if (lane !== "house") {
      const gemLane = lane === "neon" ? "neon" : lane === "hydrogen" || lane === "fable" ? "hydrogen" : lane === "argon" ? "argon" : "carbon";
      try {
        const { runGeminiLane, geminiLanesReady } = await import("./engines/gemini-lanes");
        if (!geminiLanesReady()) throw new Error("Gemini lane key is not set");
        const userText = history.filter((m) => m.role === "user").map((m) => m.content).slice(-3).join("\n\n");
        const prompt = [input.extra, input.routeHint, userText].filter(Boolean).join("\n\n") || "Continue.";
        const secondary = await runGeminiLane(gemLane, prompt, sys);
        return {
          ok: true as const,
          text: secondary.text,
          lane: laneName,
          engine: "gemini-fallback" as const,
          model: secondary.model,
          note: secondary.note,
        };
      } catch (e) {
        return {
          ok: false as const,
          error: `That lane did not answer (${publicError(e)}). QAI chat was not called.`,
        };
      }
    }

    const out = await callModel(messages, advanced ? 1600 : 900, input.fallback);
    return { ok: true as const, text: out.text, lane: laneName, engine: out.engine, model: out.engine === "qai2-v21" ? QAI2_MODEL : GEMINI_MODEL };
  } catch (e) {
    return { ok: false as const, error: publicError(e) };
  }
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

export async function chamberImage() {
  return {
    ok: false as const,
    error: "Image generation moved to the studio lane so it cannot use the QAI Gemini key.",
  };
}

export async function chamberVideo() {
  return {
    ok: false as const,
    error: "Video generation moved to the studio lane so it cannot use the QAI Gemini key.",
  };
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
