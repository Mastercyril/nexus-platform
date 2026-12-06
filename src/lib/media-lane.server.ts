// Studio lane. Vercel AI Gateway only.
// Never imports the QAI chamber, never reads GEMINI_API_KEY, CHAMBER_TOKEN,
// PUTER_API_TOKEN, or XAI_API_KEY, and never calls api.x.ai or QAI2.
if (typeof window !== "undefined") {
  throw new Error("Studio lane is server-only");
}

const GATEWAY = "https://ai-gateway.vercel.sh/v1";
const IMAGE_MODEL = "google/gemini-2.5-flash-image";
const VIDEO_MODEL = "google/veo-3.1-fast";

export type StudioImage =
  | { ok: true; url: string; model: string; engine: "studio-gateway"; pending?: false }
  | { ok: false; error: string; pending?: false };

export type StudioVideo =
  | { ok: true; url: string; model: string; engine: "studio-gateway"; pending?: false }
  | { ok: true; pending: true; requestId: string; model: string; engine: "studio-gateway" }
  | { ok: false; error: string; pending?: false };

function gatewayKey() {
  return process.env.AI_GATEWAY_API_KEY?.trim() || process.env.VERCEL_OIDC_TOKEN?.trim() || "";
}

function soft(detail: string, secret: string) {
  const cleaned = (secret ? detail.split(secret).join("") : detail)
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\b(401|402|403)\b/g, "")
    .replace(/failed to fetch/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 160);
}

function contained(status: number, detail: string, secret: string): string {
  if (status === 401 || status === 402 || status === 403 || status === 404 || status === 429) {
    return "Pictures and video stay on Vercel AI Gateway. Chat was not called.";
  }
  return soft(detail, secret) || "Pictures and video did not finish. Chat was not called.";
}

function missingKey(): StudioImage {
  return {
    ok: false,
    error: "Pictures and video use Vercel AI Gateway. Set AI_GATEWAY_API_KEY, then redeploy. Chat was not called.",
  };
}

async function gatewayImage(prompt: string, key: string): Promise<StudioImage> {
  const response = await fetch(`${GATEWAY}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: IMAGE_MODEL,
      messages: [{ role: "user", content: prompt }],
      modalities: ["image"],
    }),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await response.json().catch(() => ({}))) as {
    error?: { message?: string } | string;
    choices?: {
      message?: {
        content?: string | { type?: string; image_url?: { url?: string } | string }[];
        images?: { image_url?: { url?: string } }[];
      };
    }[];
  };
  const errText = typeof data.error === "string" ? data.error : data.error?.message || "";
  if (!response.ok) return { ok: false, error: contained(response.status, errText, key) };
  const message = data.choices?.[0]?.message;
  const fromImages = message?.images?.[0]?.image_url?.url || "";
  if (fromImages.startsWith("data:image/") || fromImages.startsWith("https://")) {
    return { ok: true, url: fromImages, model: IMAGE_MODEL, engine: "studio-gateway" };
  }
  const parts = Array.isArray(message?.content) ? message.content : [];
  for (const part of parts) {
    const url = typeof part.image_url === "string" ? part.image_url : part.image_url?.url;
    if (url && (url.startsWith("data:image/") || url.startsWith("https://"))) {
      return { ok: true, url, model: IMAGE_MODEL, engine: "studio-gateway" };
    }
  }
  return { ok: false, error: "Vercel AI Gateway returned no picture. Chat was not called." };
}

async function gatewayVideo(prompt: string, key: string): Promise<StudioVideo> {
  const response = await fetch(`${GATEWAY}/videos/generations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: VIDEO_MODEL, prompt, duration: 6, aspect_ratio: "16:9" }),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await response.json().catch(() => ({}))) as {
    error?: { message?: string } | string;
    id?: string;
    request_id?: string;
    data?: { url?: string }[];
    video?: { url?: string };
  };
  const errText = typeof data.error === "string" ? data.error : data.error?.message || "";
  if (!response.ok) return { ok: false, error: contained(response.status, errText, key) };
  const url = data.video?.url || data.data?.[0]?.url || "";
  if (url.startsWith("https://")) return { ok: true, url, model: VIDEO_MODEL, engine: "studio-gateway" };
  const requestId = data.request_id || data.id || "";
  if (!/^[A-Za-z0-9_.:-]{8,160}$/.test(requestId)) {
    return { ok: false, error: "Vercel AI Gateway did not start the clip. Chat was not called." };
  }
  return { ok: true, pending: true, requestId, model: VIDEO_MODEL, engine: "studio-gateway" };
}

export async function generateStudioImage(promptRaw: string): Promise<StudioImage> {
  const prompt = promptRaw.trim().slice(0, 800);
  if (!prompt) return { ok: false, error: "Say what to draw." };
  const key = gatewayKey();
  if (!key) return missingKey();
  try {
    return await gatewayImage(prompt, key);
  } catch {
    return { ok: false, error: "Vercel AI Gateway did not finish the picture. Chat was not called." };
  }
}

export async function generateStudioVideo(promptRaw: string): Promise<StudioVideo> {
  const prompt = promptRaw.trim().slice(0, 800);
  if (!prompt) return { ok: false, error: "Say what the clip should show." };
  const key = gatewayKey();
  if (!key) return missingKey();
  try {
    return await gatewayVideo(prompt, key);
  } catch {
    return { ok: false, error: "Vercel AI Gateway did not finish the clip. Chat was not called." };
  }
}

export async function pollStudioVideo(requestIdRaw: string): Promise<StudioVideo> {
  const requestId = requestIdRaw.trim();
  if (!/^[A-Za-z0-9_.:-]{8,160}$/.test(requestId)) {
    return { ok: false, error: "That studio clip id is not valid. Chat was not called." };
  }
  const key = gatewayKey();
  if (!key) return missingKey();
  try {
    const response = await fetch(`${GATEWAY}/videos/${encodeURIComponent(requestId)}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    const data = (await response.json().catch(() => ({}))) as {
      status?: string;
      model?: string;
      video?: { url?: string };
      data?: { url?: string }[];
      error?: { message?: string } | string;
    };
    const errText = typeof data.error === "string" ? data.error : data.error?.message || "";
    if (!response.ok) return { ok: false, error: contained(response.status, errText, key) };
    const url = data.video?.url || data.data?.[0]?.url || "";
    const status = (data.status || "").toLowerCase();
    if (url.startsWith("https://") && (status === "done" || status === "completed" || status === "succeeded" || !status)) {
      return { ok: true, url, model: data.model || VIDEO_MODEL, engine: "studio-gateway" };
    }
    if (status === "failed" || status === "expired") {
      return { ok: false, error: "Vercel AI Gateway could not finish that clip. Chat was not called." };
    }
    return { ok: true, pending: true, requestId, model: data.model || VIDEO_MODEL, engine: "studio-gateway" };
  } catch {
    return { ok: true, pending: true, requestId, model: VIDEO_MODEL, engine: "studio-gateway" };
  }
}
