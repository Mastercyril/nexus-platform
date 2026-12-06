// Compatibility exports for existing callers; Studio/Gateway is no longer used.
import { generateGeminiMedia } from "./gemini-media.server.ts";

export function generateStudioImage(prompt: string) {
  return generateGeminiMedia("image", prompt);
}

export function generateStudioVideo(prompt: string) {
  return generateGeminiMedia("video", prompt);
}
