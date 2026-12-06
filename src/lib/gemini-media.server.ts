// Server-only Gemini media through Puter. Never invokes Astra, house QAI or AI Gateway.
import { initPuterMedia } from "./puter-node.server.ts";

if (typeof window !== "undefined") throw new Error("Gemini media is server-only");

const IMAGE_MODEL = "gemini-3.1-flash-image";
const VIDEO_MODEL = "gemini-omni-1.2-flash";
export type GeminiMediaKind = "image" | "video";
export type GeminiMediaResult =
  { ok: true; url: string; model: string; engine: "gemini-puter" } | { ok: false; error: string };

function mediaError(error: unknown): string {
  // Allow-listed messages only: upstream errors can include credentials or URLs.
  const outer = error as {
    code?: string;
    errorCode?: string;
    status?: number;
    error?: { code?: string; errorCode?: string };
  } | null;
  const e = outer?.error && typeof outer.error === "object" ? outer.error : outer;
  if (e?.errorCode === "moderation_flagged")
    return "Puter could not generate that request. Try a different description. QAI chat is unchanged.";
  if (e?.code === "insufficient_funds" || outer?.status === 402)
    return "The Puter account needs more AI credits for this generation. QAI chat is unchanged.";
  if (
    outer?.status === 401 ||
    ["access_denied", "token_auth_failed", "reauth_required"].includes(e?.code || "")
  ) {
    return "Check the server's PUTER_API_TOKEN and its permissions. Gemini upload-analysis credentials are separate.";
  }
  return "Gemini/Puter media did not finish. QAI chat is unchanged. No fallback generation was started.";
}

export async function generateGeminiMedia(
  kind: GeminiMediaKind,
  rawPrompt: string,
): Promise<GeminiMediaResult> {
  const prompt = rawPrompt.trim();
  if (!prompt || prompt.length > 800)
    return { ok: false, error: "Enter a media description between 1 and 800 characters." };
  const token = process.env.PUTER_API_TOKEN?.trim();
  if (!token)
    return {
      ok: false,
      error:
        "Set PUTER_API_TOKEN for Gemini's Puter media tools, then redeploy. QAI chat is unchanged.",
    };

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Stay below the existing five-minute function budget. A timed-out upstream
    // generation may continue: never automatically resubmit a paid request.
    return await Promise.race([
      generate(kind, prompt, token),
      new Promise<GeminiMediaResult>((resolve) => {
        timer = setTimeout(
          () =>
            resolve({
              ok: false,
              error:
                "Generation may still be running at Puter. Check the Puter account before resubmitting; another request can spend credits again. QAI chat is unchanged.",
            }),
          240_000,
        );
      }),
    ]);
  } catch (error) {
    return { ok: false, error: mediaError(error) };
  } finally {
    clearTimeout(timer);
  }
}

async function generate(
  kind: GeminiMediaKind,
  prompt: string,
  token: string,
): Promise<GeminiMediaResult> {
  // Send the user's visual request directly to Gemini; no chat-model prerequisite.
  const puter = initPuterMedia(token);
  let result;
  try {
    result =
      kind === "image"
        ? await puter.ai.txt2img(prompt, { model: IMAGE_MODEL, provider: "gemini", quality: "512" })
        : await puter.ai.txt2vid(prompt, {
            model: VIDEO_MODEL,
            provider: "gemini-video-generation",
            size: "360p",
          });
  } catch (error) {
    logFailure(error);
    return { ok: false, error: mediaError(error) };
  }
  const url = result?.src;
  const inline =
    kind === "image"
      ? /^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/
      : /^data:video\/mp4;base64,[a-zA-Z0-9+/=]+$/;
  if (
    typeof url !== "string" ||
    url.length > 4_000_000 ||
    url.includes(token) ||
    !(inline.test(url) || validHttps(url))
  ) {
    return {
      ok: false,
      error:
        "Puter returned no displayable media within the response size limit. QAI chat is unchanged.",
    };
  }
  return {
    ok: true,
    url,
    model: kind === "image" ? IMAGE_MODEL : VIDEO_MODEL,
    engine: "gemini-puter",
  };
}

function validHttps(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function logFailure(error: unknown) {
  const e = error as {
    code?: unknown;
    message?: unknown;
    status?: unknown;
    error?: { code?: unknown };
  } | null;
  const code = e?.error?.code ?? e?.code;
  const allowed = [
    "insufficient_funds",
    "moderation_flagged",
    "token_auth_failed",
    "reauth_required",
    "access_denied",
    "bad_request",
    "upstream_timeout",
    "upstream_failed",
    "request_timeout",
  ];
  const category =
    typeof code === "string" && allowed.includes(code)
      ? code
      : typeof e?.message === "string" && /invalid.*url/i.test(e.message)
        ? "invalid_url"
        : typeof e?.message === "string" &&
            /401|unauthori[sz]ed|access token|bearer|403|forbidden/i.test(e.message)
          ? "authentication"
          : "upstream_error";
  // Never log the upstream message, raw code, token, prompt, or URL.
  console.error("Gemini media request failed", { category });
}
