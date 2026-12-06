// Compatibility exports for existing callers; Studio/Gateway is no longer used.
import { generateAstraMedia } from "./astra-media.server.ts";

export function generateStudioImage(prompt: string) {
  return generateAstraMedia("image", prompt);
}

export function generateStudioVideo(prompt: string) {
  return generateAstraMedia("video", prompt);
}
