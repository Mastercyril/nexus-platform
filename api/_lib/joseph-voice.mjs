/**
 * Joseph voice, server side. Uses the project's HF_TOKEN so every visitor
 * draws on the owner's Hugging Face quota instead of their own anonymous one
 * (anonymous calls are refused after the first line). Returns WAV bytes.
 */
const SPACE = "https://resembleai-chatterbox.hf.space";
let refBytes = null;
let uploaded = "";

function auth() {
  const t = process.env.HF_TOKEN || process.env.HUGGINGFACE_TOKEN || "";
  return t ? { Authorization: `Bearer ${t}` } : {};
}

async function reference(origin, signal) {
  if (refBytes) return refBytes;
  const res = await fetch(new URL("/face/voice/q-ref.wav", origin), { signal });
  if (!res.ok) throw new Error("voice clip");
  refBytes = Buffer.from(await res.arrayBuffer());
  return refBytes;
}

async function upload(origin, signal) {
  if (uploaded) return uploaded;
  const body = new FormData();
  body.append("files", new Blob([await reference(origin, signal)], { type: "audio/wav" }), "q-ref.wav");
  const res = await fetch(`${SPACE}/gradio_api/upload`, { method: "POST", headers: auth(), body, signal });
  const data = await res.json().catch(() => null);
  const path = Array.isArray(data) ? data[0] : "";
  if (!res.ok || !path) throw new Error("voice upload");
  uploaded = path;
  return path;
}

function completeUrl(sse) {
  for (const block of sse.split("\n\n")) {
    if (block.includes("event: error")) throw new Error("voice busy");
    if (!block.includes("event: complete")) continue;
    const line = block.split("\n").find((r) => r.startsWith("data:"));
    if (!line) continue;
    const data = JSON.parse(line.slice(5).trim());
    const row = Array.isArray(data) ? data[0] : data;
    if (row?.url) return row.url;
  }
  throw new Error("voice");
}

async function once(line, origin, signal) {
  const path = await upload(origin, signal);
  const start = await fetch(`${SPACE}/gradio_api/call/generate_tts_audio`, {
    method: "POST",
    headers: { ...auth(), "Content-Type": "application/json" },
    body: JSON.stringify({
      data: [line, { path, orig_name: "q-ref.wav", mime_type: "audio/wav", meta: { _type: "gradio.FileData" } }, 0.5, 0.8, 13, 0.5, false],
    }),
    signal,
  });
  const started = await start.json().catch(() => ({}));
  if (!start.ok || !started.event_id) throw new Error("voice start");
  const stream = await fetch(`${SPACE}/gradio_api/call/generate_tts_audio/${started.event_id}`, { headers: auth(), signal });
  const url = completeUrl(await stream.text());
  const audio = await fetch(url, { headers: auth(), signal });
  if (!audio.ok) throw new Error("voice fetch");
  const bytes = Buffer.from(await audio.arrayBuffer());
  if (bytes.length < 44) throw new Error("voice empty");
  return bytes;
}

export async function josephVoice(text, origin, timeoutMs = 40000) {
  const line = String(text || "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!line) throw new Error("empty");
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    return await once(line, origin, signal);
  } catch {
    uploaded = ""; // stale upload path or a busy GPU: one fresh try
    return await once(line, origin, signal);
  }
}
