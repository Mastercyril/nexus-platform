// Studio lane. Images and video only.
// Never imports the QAI chamber, never reads GEMINI_API_KEY, never calls QAI2.
if (typeof window !== "undefined") {
  throw new Error("Studio lane is server-only");
}

const IMAGE_MODELS = ["gemini-2.5-flash-image", "gemini-3.1-flash-image"];
const XAI_IMAGE_MODELS = ["grok-imagine-image-2.0", "grok-imagine-image"];
const XAI_VIDEO_MODELS = ["grok-imagine-video-1.5", "grok-imagine-video"];

export type StudioImage =
  | { ok: true; url: string; model: string; engine: "studio-gemini" | "studio-xai"; pending?: false }
  | { ok: false; error: string; pending?: false };

export type StudioVideo =
  | { ok: true; url: string; model: string; engine: "studio-xai"; pending?: false }
  | { ok: true; pending: true; requestId: string; model: string; engine: "studio-xai" }
  | { ok: false; error: string; pending?: false };

function mediaKey() {
  return process.env.GEMINI_MEDIA_API_KEY?.trim() || "";
}

function xaiKey() {
  return process.env.XAI_API_KEY?.trim() || "";
}

function gatewayKey() {
  return process.env.AI_GATEWAY_API_KEY?.trim() || process.env.CHAMBER_TOKEN?.trim() || "";
}

function puterMediaToken() {
  return process.env.PUTER_MEDIA_TOKEN?.trim() || process.env.PUTER_API_TOKEN?.trim() || "";
}

async function puterMedia(kind: "image" | "video", prompt: string, token: string) {
  const response = await fetch("https://api.puter.com/drivers/call", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(
      kind === "image"
        ? { interface: "puter-image-generation", driver: "ai-image", method: "generate", args: { prompt } }
        : { interface: "puter-video-generation", driver: "ai-video", method: "generate", args: { prompt, seconds: 6 } },
    ),
    signal: AbortSignal.timeout(kind === "video" ? 90000 : 50000),
  });
  const data = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    result?: string;
    error?: { message?: string } | string;
    message?: string;
  };
  const err = typeof data.error === "string" ? data.error : data.error?.message || data.message || "";
  if (!response.ok || data.success === false) {
    return { ok: false as const, error: studioError(response.status, scrub(err, token)) };
  }
  const url = typeof data.result === "string" ? data.result : "";
  if (!url) return { ok: false as const, error: "Puter returned no media. QAI chat was not called." };
  return { ok: true as const, url };
}

function scrub(message: string, secret: string) {
  const cleaned = (secret ? message.split(secret).join("") : message).replace(/https?:\/\/\S+/g, "").trim();
  return cleaned.slice(0, 180);
}

function studioError(status: number, detail: string) {
  if (status === 401) return "Studio lane was not authorized. QAI chat was not called and is unchanged.";
  if (status === 402 || status === 403) return "Studio lane needs its own credits or billing. QAI chat was not called and is unchanged.";
  if (status === 429) return "Studio lane is rate-limited. Wait a moment and try again. QAI chat was not called.";
  if (status === 404) return "That studio model is not available on this key. QAI chat was not called.";
  return detail || `Studio lane failed (${status}). QAI chat was not called.`;
}

async function geminiImage(prompt: string, key: string): Promise<StudioImage | null> {
  let lastStatus = 0;
  let lastDetail = "";
  for (const model of IMAGE_MODELS) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ["IMAGE"] },
        }),
        signal: AbortSignal.timeout(50000),
      },
    );
    const data = (await response.json().catch(() => ({}))) as {
      error?: { message?: string; status?: string };
      candidates?: {
        content?: {
          parts?: {
            inlineData?: { mimeType?: string; data?: string };
            inline_data?: { mime_type?: string; data?: string };
          }[];
        };
      }[];
    };
    if (response.status === 404) continue;
    if (!response.ok) {
      lastStatus = response.status;
      lastDetail = scrub(data.error?.message || "", key);
      // A bad media key must not be retried against QAI's GEMINI_API_KEY.
      if (response.status === 401 || response.status === 402 || response.status === 403) break;
      continue;
    }
    const parts = data.candidates?.[0]?.content?.parts || [];
    const imagePart = parts.find((part) => part.inlineData?.data || part.inline_data?.data);
    const base64 = imagePart?.inlineData?.data || imagePart?.inline_data?.data;
    if (!base64) continue;
    const mimeType = imagePart?.inlineData?.mimeType || imagePart?.inline_data?.mime_type || "image/png";
    return { ok: true, url: `data:${mimeType};base64,${base64}`, model, engine: "studio-gemini" };
  }
  if (lastStatus === 401 || lastStatus === 402 || lastStatus === 403) {
    return { ok: false, error: studioError(lastStatus, lastDetail) };
  }
  return null;
}

async function xaiImage(prompt: string, key: string): Promise<StudioImage> {
  let lastStatus = 0;
  let lastDetail = "";
  for (const model of XAI_IMAGE_MODELS) {
    const response = await fetch("https://api.x.ai/v1/images/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, prompt, response_format: "url", n: 1 }),
      signal: AbortSignal.timeout(50000),
    });
    const data = (await response.json().catch(() => ({}))) as {
      error?: { message?: string } | string;
      data?: { url?: string; b64_json?: string }[];
    };
    const errText = typeof data.error === "string" ? data.error : data.error?.message || "";
    if (response.status === 404) continue;
    if (!response.ok) {
      lastStatus = response.status;
      lastDetail = scrub(errText, key);
      if (response.status === 401 || response.status === 402 || response.status === 403) break;
      continue;
    }
    const first = data.data?.[0];
    if (first?.url) return { ok: true, url: first.url, model, engine: "studio-xai" };
    if (first?.b64_json) return { ok: true, url: `data:image/png;base64,${first.b64_json}`, model, engine: "studio-xai" };
    lastDetail = "Studio returned no image";
  }
  return { ok: false, error: studioError(lastStatus, lastDetail) };
}


async function hydrogenImage(prompt: string, key: string): Promise<StudioImage> {
  const response = await fetch("https://ai-gateway.vercel.sh/v1/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: "spacexai/grok-imagine-image", prompt, n: 1 }),
    signal: AbortSignal.timeout(50000),
  });
  const data = (await response.json().catch(() => ({}))) as {
    error?: { message?: string } | string;
    data?: { url?: string; b64_json?: string }[];
  };
  const errText = typeof data.error === "string" ? data.error : data.error?.message || "";
  if (!response.ok) return { ok: false, error: studioError(response.status, scrub(errText, key)) };
  const first = data.data?.[0];
  if (first?.url) return { ok: true, url: first.url, model: "spacexai/grok-imagine-image", engine: "studio-xai" };
  if (first?.b64_json) return { ok: true, url: `data:image/jpeg;base64,${first.b64_json}`, model: "spacexai/grok-imagine-image", engine: "studio-xai" };
  return { ok: false, error: "Hydrogen returned no picture. QAI chat was not called." };
}

async function hydrogenVideo(prompt: string, key: string): Promise<StudioVideo> {
  const response = await fetch("https://ai-gateway.vercel.sh/v4/ai/video-model/start", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      "ai-gateway-protocol-version": "0.0.1",
      "ai-video-model-specification-version": "4",
      "ai-model-id": "spacexai/grok-imagine-video",
    },
    body: JSON.stringify({ prompt, duration: 6, aspectRatio: "16:9" }),
    signal: AbortSignal.timeout(25000),
  });
  const data = (await response.json().catch(() => ({}))) as {
    error?: { message?: string } | string;
    operation?: string;
    id?: string;
  };
  const errText = typeof data.error === "string" ? data.error : data.error?.message || "";
  if (!response.ok) return { ok: false, error: studioError(response.status, scrub(errText, key)) };
  const requestId = data.operation || data.id || "";
  if (!requestId) return { ok: false, error: "Hydrogen did not start the clip. QAI chat was not called." };
  return { ok: true, pending: true, requestId, model: "spacexai/grok-imagine-video", engine: "studio-xai" };
}

export async function generateStudioImage(promptRaw: string): Promise<StudioImage> {
  const prompt = promptRaw.trim().slice(0, 800);
  if (!prompt) return { ok: false, error: "Say what to draw." };

  const gemini = mediaKey();
  if (gemini) {
    try {
      const picture = await geminiImage(prompt, gemini);
      if (picture?.ok) return picture;
      // 401/402 on the media key stays in the studio lane. Fall through to xAI
      // only when that key is present. Never touch GEMINI_API_KEY or QAI2.
      if (picture && !picture.ok && !xaiKey()) return picture;
    } catch {
      if (!xaiKey()) return { ok: false, error: "Studio image lane could not reach Gemini. QAI chat was not called." };
    }
  }

  const puter = puterMediaToken();
  if (puter) {
    try {
      const picture = await puterMedia("image", prompt, puter);
      if (picture.ok) return { ok: true, url: picture.url, model: "puter-ai-image", engine: "studio-xai" };
      if (!xaiKey() && !gatewayKey()) return { ok: false, error: picture.error };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!xaiKey() && !gatewayKey()) {
        if (/timeout|abort/i.test(message)) return { ok: false, error: "Puter image timed out. QAI chat was not called." };
        return { ok: false, error: "Puter image lane could not be reached. QAI chat was not called." };
      }
    }
  }

  const xai = xaiKey();
  if (xai) {
    try {
      return await xaiImage(prompt, xai);
    } catch {
      /* fall through to Hydrogen */
    }
  }
  const gate = gatewayKey();
  if (gate) {
    try {
      return await hydrogenImage(prompt, gate);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/timeout|abort/i.test(message)) return { ok: false, error: "Studio image timed out. QAI chat was not called." };
      return { ok: false, error: "Hydrogen image lane could not be reached. QAI chat was not called." };
    }
  }
  return {
    ok: false,
    error: "Studio image lane is separate from QAI. Set PUTER_MEDIA_TOKEN. QAI was not called.",
  };
}

async function startXaiVideo(prompt: string, key: string, model: string) {
  const response = await fetch("https://api.x.ai/v1/videos/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, prompt, duration: 6, aspect_ratio: "16:9" }),
    signal: AbortSignal.timeout(25000),
  });
  const data = (await response.json().catch(() => ({}))) as {
    request_id?: string;
    id?: string;
    error?: { message?: string } | string;
  };
  const errText = typeof data.error === "string" ? data.error : data.error?.message || "";
  return { status: response.status, requestId: data.request_id || data.id || "", detail: scrub(errText, key), model };
}

export async function generateStudioVideo(promptRaw: string): Promise<StudioVideo> {
  const prompt = promptRaw.trim().slice(0, 800);
  if (!prompt) return { ok: false, error: "Say what the clip should show." };
  const puter = puterMediaToken();
  if (puter) {
    try {
      const clip = await puterMedia("video", prompt, puter);
      if (clip.ok) return { ok: true, url: clip.url, model: "puter-ai-video", engine: "studio-xai" };
      if (!xaiKey()) return { ok: false, error: clip.error };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!xaiKey()) {
        if (/timeout|abort/i.test(message)) return { ok: false, error: "Puter video timed out. QAI chat was not called." };
        return { ok: false, error: "Puter video lane could not be reached. QAI chat was not called." };
      }
    }
  }
  const key = xaiKey();
  if (!key) {
    const gate = gatewayKey();
    if (!gate) {
      return {
        ok: false,
        error: "Studio video lane is separate from QAI. Set AI_GATEWAY_API_KEY for Hydrogen. QAI was not called.",
      };
    }
    try {
      return await hydrogenVideo(prompt, gate);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/timeout|abort/i.test(message)) return { ok: false, error: "Studio video did not start in time. QAI chat was not called." };
      return { ok: false, error: "Hydrogen video lane could not be reached. QAI chat was not called." };
    }
  }
  let lastStatus = 0;
  let lastDetail = "";
  for (const model of XAI_VIDEO_MODELS) {
    try {
      const started = await startXaiVideo(prompt, key, model);
      if (started.status === 404) continue;
      if (!started.requestId || started.status >= 400) {
        lastStatus = started.status;
        lastDetail = started.detail;
        if (started.status === 401 || started.status === 402 || started.status === 403) break;
        continue;
      }
      return { ok: true, pending: true, requestId: started.requestId, model, engine: "studio-xai" };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/timeout|abort/i.test(message)) return { ok: false, error: "Studio video did not start in time. QAI chat was not called." };
      lastDetail = "Studio video lane could not be reached";
    }
  }
  return { ok: false, error: studioError(lastStatus, lastDetail) };
}

export async function pollStudioVideo(requestIdRaw: string): Promise<StudioVideo> {
  const requestId = requestIdRaw.trim();
  if (!/^[A-Za-z0-9_-]{8,120}$/.test(requestId)) return { ok: false, error: "That studio clip id is not valid." };
  const key = xaiKey();
  if (!key) return { ok: false, error: "Studio video lane is not configured. QAI chat was not called." };
  try {
    const response = await fetch(`https://api.x.ai/v1/videos/${encodeURIComponent(requestId)}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(20000),
    });
    const data = (await response.json().catch(() => ({}))) as {
      status?: string;
      model?: string;
      video?: { url?: string };
      error?: { message?: string } | string;
    };
    const errText = typeof data.error === "string" ? data.error : data.error?.message || "";
    if (!response.ok) return { ok: false, error: studioError(response.status, scrub(errText, key)) };
    const status = (data.status || "").toLowerCase();
    if (status === "failed" || status === "expired") {
      return { ok: false, error: scrub(errText, key) || "Studio could not finish that clip. QAI chat was not called." };
    }
    const url = data.video?.url || "";
    if (status === "done" && url) {
      return { ok: true, url, model: data.model || "grok-imagine-video", engine: "studio-xai" };
    }
    return { ok: true, pending: true, requestId, model: data.model || "grok-imagine-video", engine: "studio-xai" };
  } catch {
    return { ok: true, pending: true, requestId, model: "grok-imagine-video", engine: "studio-xai" };
  }
}
