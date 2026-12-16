import { validateAttachments, type ChatAttachment } from "./chat-attachments";
import { createServerFn } from "@tanstack/react-start";

type Msg = { role: "system" | "user" | "assistant"; content: string };
type Lane = "house" | "fable" | "carbon" | "argon" | "hydrogen" | "neon" | "astra";

function asLane(value: unknown, deep: boolean): Lane {
  if (
    value === "fable" ||
    value === "carbon" ||
    value === "argon" ||
    value === "hydrogen" ||
    value === "neon" ||
    value === "house" ||
    value === "astra"
  )
    return value;
  return deep ? "carbon" : "house";
}

function asMessages(value: unknown): Msg[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((m): m is Msg => !!m && typeof m === "object" && typeof (m as Msg).content === "string")
    .map((m) => {
      const role: Msg["role"] = m.role === "assistant" || m.role === "system" ? m.role : "user";
      return { role, content: m.content.slice(0, 12000) };
    })
    .slice(-14);
}

export const askChamber = createServerFn({ method: "POST" })
  .validator((input: {
    messages?: Msg[];
    deep?: boolean;
    lane?: string;
    fallback?: boolean;
    routeHint?: string;
    extra?: string;
    attachments?: ChatAttachment[];
    connectors?: { id?: string; name?: string; extra?: string; hasKey?: boolean; key?: string }[];
    mode?: string;
    qlink?: boolean;
    nexusCode?: string;
    nexusSecret?: string;
  }) => {
    const modeRaw = String(input?.mode || "");
    const mode = ([
      "fast",
      "deep",
      "math",
      "research",
      "task",
      "code",
      "game",
      "grok",
      "supreme",
    ].includes(modeRaw)
      ? modeRaw
      : undefined) as
      | "fast"
      | "deep"
      | "math"
      | "research"
      | "task"
      | "code"
      | "game"
      | "grok"
      | "supreme"
      | undefined;
    return {
      messages: asMessages(input?.messages),
      deep: !!input?.deep,
      lane: asLane(input?.lane, !!input?.deep),
      fallback: input?.fallback !== false,
      routeHint: typeof input?.routeHint === "string" ? input.routeHint.slice(0, 400) : "",
      extra: typeof input?.extra === "string" ? input.extra.slice(0, 2000) : "",
      attachments: validateAttachments(input?.attachments),
      connectors: Array.isArray(input?.connectors)
        ? input.connectors.slice(0, 16).flatMap((row) => {
            const id = String(row?.id || "").slice(0, 40);
            if (!id) return [];
            return [{
              id,
              name: String(row?.name || id).slice(0, 80),
              extra: String(row?.extra || "").slice(0, 300),
              hasKey: Boolean(row?.hasKey || row?.key),
            }];
          })
        : [],
      mode,
      qlink: input?.qlink !== false,
      nexusCode: typeof input?.nexusCode === "string" ? input.nexusCode.slice(0, 80) : "",
      nexusSecret: typeof input?.nexusSecret === "string" ? input.nexusSecret.slice(0, 128) : "",
    };
  })
  .handler(async ({ data }) => {
    const { chamberChat } = await import("./chamber.server");
    return chamberChat({
      ...data,
      qlink: data.qlink,
      nexus: data.nexusCode && data.nexusSecret ? { code: data.nexusCode, secret: data.nexusSecret } : undefined,
    });
  });

export const readSite = createServerFn({ method: "POST" })
  .validator((input: { url?: string }) => ({ url: String(input?.url || "").slice(0, 500) }))
  .handler(async ({ data }) => {
    const { readPublicPage } = await import("./chamber.server");
    try {
      return await readPublicPage(data.url);
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : "Could not read that page" };
    }
  });

export const workSite = createServerFn({ method: "POST" })
  .validator((input: { url?: string; task?: string; mode?: string; deep?: boolean; lane?: string }) => ({
    url: String(input?.url || "").slice(0, 500),
    task: String(input?.task || "").slice(0, 4000),
    mode: input?.mode === "build" ? "build" : "do",
    deep: !!input?.deep,
    lane: asLane(input?.lane, !!input?.deep),
  }))
  .handler(async ({ data }) => {
    const { readPublicPage, chamberChat, pullHtml } = await import("./chamber.server");
    let page: Awaited<ReturnType<typeof readPublicPage>> | null = null;
    const steps: string[] = [];
    if (data.url) {
      try {
        page = await readPublicPage(data.url);
        steps.push(`Opened ${page.title || page.url}`);
        steps.push(`Read ${page.text.length} characters of public text`);
      } catch (e) {
        steps.push(e instanceof Error ? e.message : "Could not open the page");
      }
    } else {
      steps.push("No page URL — working from the task alone");
    }
    const task = data.task || (data.mode === "build" ? "Rebuild this page as a cleaner single file" : "Summarize this page and list what a person could do next");
    const pageBlock = page
      ? `PAGE: ${page.url}\nTITLE: ${page.title}\nTEXT:\n${page.text}\nLINKS:\n${page.links.map((l) => `- ${l.text} ${l.href}`).join("\n")}`
      : "No page text was loaded.";
    const extra =
      data.mode === "build"
        ? `You are rebuilding a page inside Nexus. ${pageBlock}\n\nTASK: ${task}\n\nReturn a short plan, then one complete HTML document in a single \`\`\`html fence. The page must be self-contained.`
        : `You are Nexus acting on a public page the way a site assistant would: read, decide, and produce the result. You cannot click, log in, or purchase. ${pageBlock}\n\nTASK: ${task}\n\nReply with the result and a concise account of what you did.`;
    const out = await chamberChat({
      messages: [{ role: "user", content: task }],
      deep: data.lane !== "house",
      lane: data.lane,
      fallback: true,
      extra,
      routeHint: data.mode === "build" ? "GENESIS build" : "OPUS task",
    });
    if (!out.ok) return { ok: false as const, error: out.error, steps };
    steps.push(data.mode === "build" ? "Wrote a page preview" : "Finished the task");
    const html = data.mode === "build" ? pullHtml(out.text) : "";
    return {
      ok: true as const,
      steps,
      answer: out.text,
      html,
      title: page?.title || "",
      links: page?.links || [],
      lane: out.lane,
    };
  });

export const probeKey = createServerFn({ method: "POST" })
  .validator((input: { id?: string; key?: string; extra?: string }) => ({
    id: String(input?.id || "").slice(0, 40),
    key: String(input?.key || "").slice(0, 800),
    extra: String(input?.extra || "").slice(0, 300),
  }))
  .handler(async ({ data }) => {
    const { probeConnector } = await import("./chamber.server");
    return probeConnector(data.id, data.key, data.extra);
  });

export const planClip = createServerFn({ method: "POST" })
  .validator((input: { prompt?: string }) => ({ prompt: String(input?.prompt || "").slice(0, 800) }))
  .handler(async ({ data }) => {
    const { chamberStoryboard } = await import("./chamber.server");
    return chamberStoryboard(data.prompt);
  });

export const makeImage = createServerFn({ method: "POST" })
  .validator((input: { prompt?: string }) => ({ prompt: String(input?.prompt || "").slice(0, 800) }))
  .handler(async ({ data }) => {
    try {
      const { generateStudioImage } = await import("./media-lane.server");
      if (!data.prompt.trim()) return { ok: false as const, error: "Say what to draw." };
      return await generateStudioImage(data.prompt);
    } catch {
      return { ok: false as const, error: "Picture did not finish. Chat was not called." };
    }
  });

export const pollVideo = createServerFn({ method: "POST" })
  .validator((input: { requestId?: string }) => ({ requestId: String(input?.requestId || "").slice(0, 1800) }))
  .handler(async ({ data }) => {
    try {
      const { pollStudioVideo } = await import("./media-lane.server");
      if (!data.requestId.trim()) return { ok: false as const, error: "Missing clip id" };
      return await pollStudioVideo(data.requestId);
    } catch {
      return { ok: false as const, error: "Video lane is unavailable. Chat is unchanged." };
    }
  });

export const makeVideo = createServerFn({ method: "POST" })
  .validator((input: { prompt?: string }) => ({ prompt: String(input?.prompt || "").slice(0, 800) }))
  .handler(async ({ data }) => {
    try {
      const { generateStudioVideo } = await import("./media-lane.server");
      if (!data.prompt.trim()) return { ok: false as const, error: "Say what the clip should show." };
      return await generateStudioVideo(data.prompt);
    } catch {
      return { ok: false as const, error: "Video did not finish. Chat was not called." };
    }
  });
