// Server-only Gemini image generation. Keep the provider key out of client code.
if (typeof window !== "undefined") {
  throw new Error("Image generation is server-only");
}

const DEFAULT_IMAGE_MODEL = "gemini-2.5-flash-image";
const MAX_PROMPT_LENGTH = 800;

function readableProviderError(status: number, message: string, model: string) {
  const detail = message.trim().slice(0, 180);
  if (status === 401) return "Google rejected the Gemini API key (401). Add a valid GEMINI_API_KEY to the Vercel project and redeploy.";
  if (status === 402 || status === 403) return "Gemini image generation is not authorized (billing, API access, or project permissions). Check Google AI billing and enable the Gemini API for the key's project.";
  if (status === 404) return `Gemini image model '${model}' is unavailable to this API project. Set GEMINI_IMAGE_MODEL in Vercel to an image-generation model enabled for your key.`;
  if (status === 429) return "Gemini image-generation quota is exhausted or rate-limited. Check the Google AI plan, billing, and image-generation quota.";
  if (status >= 500) return "Google's image service is temporarily unavailable. Please try again shortly.";
  return detail || `Gemini image generation failed (HTTP ${status}).`;
}

export async function generateNexusImage(prompt: string) {
  const key = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || "";
  if (!key) {
    return {
      ok: false as const,
      error: "Image generation is not configured. Add GEMINI_API_KEY to the Vercel project environment variables, then redeploy.",
    };
  }

  const model = process.env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt.trim().slice(0, MAX_PROMPT_LENGTH) }] }],
        generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
      }),
      signal: AbortSignal.timeout(60000),
    });
    const data = (await response.json().catch(() => ({}))) as {
      error?: { message?: string };
      candidates?: {
        content?: {
          parts?: {
            inlineData?: { mimeType?: string; data?: string };
            inline_data?: { mime_type?: string; data?: string };
          }[];
        };
      }[];
    };

    if (!response.ok) {
      return { ok: false as const, error: readableProviderError(response.status, data.error?.message || "", model) };
    }

    const parts = data.candidates?.[0]?.content?.parts || [];
    const imagePart = parts.find((part) => part.inlineData?.data || part.inline_data?.data);
    const base64 = imagePart?.inlineData?.data || imagePart?.inline_data?.data;
    if (!base64) {
      return { ok: false as const, error: "Gemini returned no image. Try a more specific prompt or check that image generation is enabled for this model and project." };
    }

    const mimeType = imagePart?.inlineData?.mimeType || imagePart?.inline_data?.mime_type || "image/png";
    return { ok: true as const, url: `data:${mimeType};base64,${base64}`, engine: "gemini" as const, model };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown image service error";
    return {
      ok: false as const,
      error: /timeout|abort/i.test(message) ? "Image generation timed out. Try again with a shorter prompt." : "Could not reach Gemini image generation. Check the Vercel function logs and try again.",
    };
  }
}
