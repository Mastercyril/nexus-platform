/**
 * Joseph voice, server side. Uses the project's HF_TOKEN and automatically
 * fails over from Chatterbox to Chatterbox-Turbo if the first space is busy.
 * Returns WAV bytes.
 */
const LANES = [
  {
    base: "https://resembleai-chatterbox.hf.space",
    endpoint: "generate_tts_audio",
    body: (line, file) => [line, file, 0.5, 0.8, 13, 0.5, false],
  },
  {
    base: "https://resembleai-chatterbox-turbo-demo.hf.space",
    endpoint: "generate",
    body: (line, file) => [line, file, 0.8, 13, 0.0, 0.95, 1000, 1.2, true],
  },
];

let refBytes = null;
const uploaded = new Map();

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

async function upload(lane, origin, signal) {
  const hit = uploaded.get(lane.base);
  if (hit) return hit;
  const body = new FormData();
  body.append("files", new Blob([await reference(origin, signal)], { type: "audio/wav" }), "q-ref.wav");
  const res = await fetch(`${lane.base}/gradio_api/upload`, { method: "POST", headers: auth(), body, signal });
  const data = await res.json().catch(() => null);
  const path = Array.isArray(data) ? data[0] : "";
  if (!res.ok || !path) throw new Error("voice upload");
  uploaded.set(lane.base, path);
  return path;
}

function completeUrl(sse) {
  for (const block of sse.replace(/\r\n/g, "\n").split("\n\n")) {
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

async function once(lane, line, origin, signal) {
  const path = await upload(lane, origin, signal);
  const file = { path, orig_name: "q-ref.wav", mime_type: "audio/wav", meta: { _type: "gradio.FileData" } };
  const start = await fetch(`${lane.base}/gradio_api/call/${lane.endpoint}`, {
    method: "POST",
    headers: { ...auth(), "Content-Type": "application/json" },
    body: JSON.stringify({ data: lane.body(line, file) }),
    signal,
  });
  const started = await start.json().catch(() => ({}));
  if (!start.ok || !started.event_id) throw new Error("voice start");
  const stream = await fetch(`${lane.base}/gradio_api/call/${lane.endpoint}/${started.event_id}`, { headers: auth(), signal });
  const url = completeUrl(await stream.text());
  if (new URL(url).origin !== lane.base) throw new Error("voice origin");
  const audio = await fetch(url, { headers: auth(), signal });
  if (!audio.ok) throw new Error("voice fetch");
  const bytes = Buffer.from(await audio.arrayBuffer());
  if (bytes.length <= 44 || bytes.toString("ascii",0,4) !== "RIFF" ||
      bytes.toString("ascii",8,12) !== "WAVE") throw new Error("voice format");
  return bytes;
}

export async function josephVoice(text, origin, timeoutMs = 40000) {
  const line = String(text || "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!line) throw new Error("empty");
  const signal = AbortSignal.timeout(timeoutMs);
  let lastErr = new Error("voice busy");
  for (const [i,lane] of LANES.entries()) {
    try {
      const deadline = i === 0 ? AbortSignal.any([signal, AbortSignal.timeout(Math.ceil(timeoutMs * 0.55))]) : signal;
      return await once(lane, line, origin, deadline);
    } catch (err) {
      uploaded.delete(lane.base);
      lastErr = err;
    }
  }
  throw lastErr;
}
