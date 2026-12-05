// Studio is independent of QAI: never import chamber.server or house credentials.
if (typeof window !== "undefined") throw new Error("Studio lane is server-only");

type StudioFailure = { ok: false; error: string; pending?: false };
type StudioSuccess = { ok: true; url: string; model: string; engine: "studio"; pending?: false };
export type StudioImage = StudioSuccess | StudioFailure;
export type StudioVideo = StudioSuccess | StudioFailure;

type MediaClient = {
  ai: {
    txt2img: (prompt: string, options: { model: string }) => Promise<{ src: string }>;
    txt2vid: (prompt: string, options: { model: string; seconds: number; size: string }) => Promise<{ src: string }>;
  };
};

function mediaError(error: unknown): StudioFailure {
  // Provider errors may contain URLs or credentials. Never forward raw messages.
  const detail = error && typeof error === "object" ? error as { code?: string; errorCode?: string; status?: number } : {};
  if (detail.errorCode === "moderation_flagged") return { ok: false, error: "Studio could not generate that content. Try another description. QAI chat was not called." };
  if (detail.code === "insufficient_funds" || detail.status === 402) return { ok: false, error: "Studio needs media credits. QAI chat was not called." };
  if (detail.code === "auth_required" || detail.code === "token_auth_failed" || detail.code === "access_denied" || detail.status === 401 || detail.status === 403) {
    return { ok: false, error: "Studio media access was not authorized. Check the media credential. QAI chat was not called." };
  }
  if (detail.code === "request_timeout" || detail.code === "upstream_timeout") return { ok: false, error: "Studio took too long to return a result. Generation may still be running; do not immediately submit again. QAI chat was not called." };
  return { ok: false, error: "Studio could not finish the media request. Check media access and credits before trying again. QAI chat was not called." };
}

async function makeClient(token: string): Promise<MediaClient> {
  // The ESM constructor bundles with Nitro; no runtime filesystem/VM bundle loader.
  // SDK 2.6.5 exports this constructor at runtime but omits it from root types.
  const { Puter } = await import("@heyputer/puter.js") as unknown as {
    Puter: new () => MediaClient & { socketEnabled: boolean; setAuthToken: (token: string) => void };
  };
  const client = new Puter();
  // Disposable server clients don't need browser sign-in, sockets or /rao calls.
  client.socketEnabled = false;
  client.setAuthToken(token);
  return client;
}

export function createStudioMedia(
  clientFactory: (token: string) => Promise<MediaClient> = makeClient,
  tokenForMedia: () => string = () => process.env.PUTER_MEDIA_TOKEN?.trim() || "",
  timeoutMs = 240_000,
) {
  async function generate(kind: "image" | "video", raw: string): Promise<StudioImage> {
    const prompt = raw.trim().slice(0, 800);
    if (!prompt) return { ok: false, error: kind === "image" ? "Say what to draw." : "Say what the clip should show." };
    const token = tokenForMedia();
    if (!token) return { ok: false, error: "Studio media is not configured in this environment. QAI chat was not called." };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const client = await clientFactory(token);
      const model = kind === "image" ? "gpt-image-2.6-flare" : "togetherai:bytedance/seedance-1.0-lite";
      // One user action = one provider request; no automatic retries/fallbacks.
      const request = kind === "image"
        ? client.ai.txt2img(prompt, { model })
        : client.ai.txt2vid(prompt, { model, seconds: 5, size: "864x480" });
      const result = await Promise.race([
        request,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject({ code: "request_timeout" }), timeoutMs);
        }),
      ]);
      const url = result?.src;
      // Keep active content and credentials out of rendered asset URLs.
      const dataPattern = kind === "image" ? /^data:image\/(?:png|jpeg|webp|gif);base64,/i : /^data:video\/mp4;base64,/i;
      let valid = typeof url === "string" && dataPattern.test(url);
      if (typeof url === "string" && url.startsWith("https://")) {
        const parsed = new URL(url);
        valid = !parsed.username && !parsed.password;
      }
      if (!valid || url.includes(token)) return { ok: false, error: "Studio returned no usable media. QAI chat was not called." };
      // Neutral UI metadata; provider branding stays out of the menu/results.
      return { ok: true, url, model: kind === "image" ? "image" : "video", engine: "studio" };
    } catch (error) {
      return mediaError(error);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return {
    generateStudioImage: (prompt: string) => generate("image", prompt),
    generateStudioVideo: (prompt: string) => generate("video", prompt),
  };
}

export const { generateStudioImage, generateStudioVideo } = createStudioMedia();
