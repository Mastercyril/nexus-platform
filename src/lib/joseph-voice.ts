/**
 * Browser voice for Q. The reference clip is public.
 * Recent lines stay in memory only. Nothing is written to the server.
 */

const SPACE = "https://resembleai-chatterbox.hf.space";
const CACHE_LIMIT = 12;

export type SpokenVoice = "joseph" | "fast";

let spoken: SpokenVoice = "joseph";
const memory = new Map<string, ArrayBuffer>();
let referenceBlob: Blob | null = null;
let uploadedPath = "";

export function setSpokenVoice(next: SpokenVoice) {
  spoken = next === "fast" ? "fast" : "joseph";
}

export function spokenVoice(): SpokenVoice {
  return spoken;
}

export function speakableLine(text: string) {
  return String(text || "").replace(/\s+/g, " ").trim().slice(0, 300);
}

export function cachedJosephLine(line: string) {
  const hit = memory.get(line);
  return hit ? hit.slice(0) : null;
}

function remember(line: string, audio: ArrayBuffer) {
  if (memory.has(line)) memory.delete(line);
  memory.set(line, audio);
  while (memory.size > CACHE_LIMIT) {
    const oldest = memory.keys().next().value;
    if (!oldest) break;
    memory.delete(oldest);
  }
}

async function referenceClip(signal: AbortSignal) {
  if (referenceBlob) return referenceBlob;
  const url = new URL("/face/voice/q-ref.wav", window.location.origin).href;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error("voice clip");
  referenceBlob = await res.blob();
  return referenceBlob;
}

async function uploadReference(file: Blob, signal: AbortSignal) {
  if (uploadedPath) return uploadedPath;
  const body = new FormData();
  body.append("files", file, "q-ref.wav");
  const res = await fetch(`${SPACE}/gradio_api/upload`, { method: "POST", body, signal });
  const data = (await res.json().catch(() => null)) as string[] | null;
  const path = Array.isArray(data) ? data[0] : "";
  if (!res.ok || !path) throw new Error("voice upload");
  uploadedPath = path;
  return path;
}

function fileData(path: string) {
  return {
    path,
    orig_name: "q-ref.wav",
    mime_type: "audio/wav",
    meta: { _type: "gradio.FileData" },
  };
}

function audioUrl(sse: string) {
  for (const block of sse.split("\n\n")) {
    if (block.includes("event: error")) throw new Error("voice");
    if (!block.includes("event: complete")) continue;
    const line = block.split("\n").find((row) => row.startsWith("data:"));
    if (!line) continue;
    const data = JSON.parse(line.slice(5).trim()) as { url?: string }[] | { url?: string };
    const row = Array.isArray(data) ? data[0] : data;
    if (row?.url) return row.url;
  }
  throw new Error("voice");
}

async function generate(line: string, path: string, signal: AbortSignal) {
  const start = await fetch(`${SPACE}/gradio_api/call/generate_tts_audio`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      data: [line, fileData(path), 0.5, 0.8, 13, 0.5, false],
    }),
    signal,
  });
  const started = (await start.json().catch(() => ({}))) as { event_id?: string };
  if (!start.ok || !started.event_id) throw new Error("voice");
  const stream = await fetch(`${SPACE}/gradio_api/call/generate_tts_audio/${started.event_id}`, { signal });
  const body = await stream.text();
  if (!stream.ok) throw new Error("voice");
  const url = audioUrl(body);
  const audio = await fetch(url, { signal });
  if (!audio.ok) throw new Error("voice");
  const bytes = await audio.arrayBuffer();
  if (bytes.byteLength < 44) throw new Error("voice");
  return bytes;
}

/** Server lane: the site's own key, so visitors never hit the anonymous quota. */
async function serverLine(line: string, signal: AbortSignal) {
  const res = await fetch("/api/chat?op=joseph", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: line }),
    signal,
  });
  if (!res.ok || !(res.headers.get("content-type") || "").includes("audio")) throw new Error("voice");
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength < 44) throw new Error("voice");
  return bytes;
}

/** One spoken line. Throws on timeout, quota, or an empty result. */
export async function josephLine(text: string, timeoutMs = 45000): Promise<ArrayBuffer> {
  const line = speakableLine(text);
  if (!line) throw new Error("voice");
  const cached = cachedJosephLine(line);
  if (cached) return cached;
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const audio = await serverLine(line, signal);
    remember(line, audio);
    return audio.slice(0);
  } catch {
    /* fall through to the direct lane */
  }
  try {
    const clip = await referenceClip(signal);
    const path = await uploadReference(clip, signal);
    const audio = await generate(line, path, signal);
    remember(line, audio);
    return audio.slice(0);
  } catch (error) {
    uploadedPath = "";
    throw error;
  }
}
