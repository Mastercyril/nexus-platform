/** One camera frame for the current turn. The JPEG is not written to storage. */

const SIGHT =
  /\b(what do you see|what can you see|look at me|can you see me|do you see me|describe me|who do you see|what am i wearing)\b/i;

export function sightAsked(text: string) {
  return SIGHT.test(String(text || ""));
}

/** Mirrored JPEG, about 512 px wide, quality 0.7. Returns null if the camera has no frame yet. */
export function captureFrame(video: HTMLVideoElement): string | null {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) return null;
  const target = 512;
  const scale = Math.min(1, target / width);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", 0.7);
}
