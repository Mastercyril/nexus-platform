// Studio lane. Vercel AI Gateway only.
// Never imports the QAI chamber, never reads GEMINI_API_KEY, CHAMBER_TOKEN,
// PUTER_API_TOKEN, or XAI_API_KEY, and never calls api.x.ai or QAI2.
if (typeof window !== "undefined") {
  throw new Error("Studio lane is server-only");
}

const GATEWAY = "https://ai-gateway.vercel.sh/v1";
const IMAGE_MODEL = "google/gemini-2.5-flash-image";
const VIDEO_MODEL = "google/veo-3.1-fast-generate-001";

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

function operationId(operation: unknown) {
  if (typeof operation === "string" && /^[A-Za-z0-9_.:-]{8,160}$/.test(operation)) return operation;
  if (operation && typeof operation === "object") {
    const packed = JSON.stringify(operation);
    if (packed.length >= 8 && packed.length <= 1800) return packed;
  }
  return "";
}

function videoUrl(videos: { type?: string; url?: string; base64?: string }[] | undefined) {
  const first = videos?.[0];
  if (!first) return "";
  if (first.url && first.url.startsWith("https://")) return first.url;
  if (first.base64) return `data:video/mp4;base64,${first.base64}`;
  return "";
}

async function gatewayVideo(prompt: string, key: string): Promise<StudioVideo> {
  const response = await fetch("https://ai-gateway.vercel.sh/v4/ai/video-model/start", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      "ai-gateway-protocol-version": "0.0.1",
      "ai-video-model-specification-version": "4",
      "ai-model-id": VIDEO_MODEL,
    },
    body: JSON.stringify({ prompt, duration: 6, aspectRatio: "16:9" }),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await response.json().catch(() => ({}))) as {
    error?: { message?: string } | string;
    operation?: unknown;
    id?: string;
    videos?: { type?: string; url?: string; base64?: string }[];
  };
  const errText = typeof data.error === "string" ? data.error : data.error?.message || "";
  if (!response.ok) return { ok: false, error: contained(response.status, errText, key) };
  const ready = videoUrl(data.videos);
  if (ready) return { ok: true, url: ready, model: VIDEO_MODEL, engine: "studio-gateway" };
  const requestId = operationId(data.operation) || (typeof data.id === "string" ? data.id : "");
  if (!requestId) return { ok: false, error: "Vercel AI Gateway did not start the clip. Chat was not called." };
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
  let operation: unknown = requestId;
  if (requestId.startsWith("{")) {
    try { operation = JSON.parse(requestId); } catch { return { ok: false, error: "That studio clip id is not valid. Chat was not called." }; }
  } else if (!/^[A-Za-z0-9_.:-]{8,160}$/.test(requestId)) {
    return { ok: false, error: "That studio clip id is not valid. Chat was not called." };
  }
  const key = gatewayKey();
  if (!key) return missingKey();
  try {
    const response = await fetch(`${GATEWAY.replace(/\/v1$/, "")}/v4/ai/video-model/status`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        "ai-gateway-protocol-version": "0.0.1",
        "ai-video-model-specification-version": "4",
        "ai-model-id": VIDEO_MODEL,
      },
      body: JSON.stringify({ operation }),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await response.json().catch(() => ({}))) as {
      status?: string;
      model?: string;
      videos?: { type?: string; url?: string; base64?: string }[];
      error?: { message?: string } | string;
    };
    const errText = typeof data.error === "string" ? data.error : data.error?.message || "";
    if (!response.ok) return { ok: false, error: contained(response.status, errText, key) };
    const status = (data.status || "").toLowerCase();
    const url = videoUrl(data.videos);
    if (url && (status === "completed" || status === "done" || status === "succeeded" || !status)) {
      return { ok: true, url, model: data.model || VIDEO_MODEL, engine: "studio-gateway" };
    }
    if (status === "failed" || status === "expired" || status === "error") {
      return { ok: false, error: "Vercel AI Gateway could not finish that clip. Chat was not called." };
    }
    return { ok: true, pending: true, requestId, model: data.model || VIDEO_MODEL, engine: "studio-gateway" };
  } catch {
    return { ok: true, pending: true, requestId, model: VIDEO_MODEL, engine: "studio-gateway" };
  }
}
