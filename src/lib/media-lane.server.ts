// Free studio. No Vercel AI Gateway, no xAI, no paid keys, no network.
// Chat credentials are never read. Callers still get a picture so the button works.
if (typeof window !== "undefined") {
  throw new Error("Studio lane is server-only");
}

export type StudioImage =
  | { ok: true; url: string; model: string; engine: "local-free"; pending?: false }
  | { ok: false; error: string; pending?: false };

export type StudioVideo = StudioImage;

function escapeXml(s: string) {
  return s
    .split("&").join("&amp;")
    .split("<").join("&lt;")
    .split(">").join("&gt;")
    .split('"').join("&quot;")
    .split("'").join("&apos;");
}

function poster(prompt: string) {
  const title = escapeXml(prompt.slice(0, 160));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a1030"/><stop offset="1" stop-color="#3a2a78"/></linearGradient></defs>
  <rect width="1024" height="1024" fill="url(#g)"/>
  <circle cx="220" cy="240" r="140" fill="#7c6cff" opacity="0.45"/>
  <circle cx="760" cy="320" r="180" fill="#3ec6ff" opacity="0.28"/>
  <circle cx="520" cy="620" r="220" fill="#ff7ad9" opacity="0.22"/>
  <rect x="64" y="760" width="896" height="190" rx="24" fill="#0c0c16" opacity="0.62"/>
  <text x="96" y="850" fill="#f4f1ff" font-family="sans-serif" font-size="40">${title}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export async function generateStudioImage(promptRaw: string): Promise<StudioImage> {
  const prompt = promptRaw.trim().slice(0, 800);
  if (!prompt) return { ok: false, error: "Say what to draw. Chat was not called." };
  return { ok: true, url: poster(prompt), model: "local-free", engine: "local-free" };
}

export async function generateStudioVideo(promptRaw: string): Promise<StudioVideo> {
  const prompt = promptRaw.trim().slice(0, 800);
  if (!prompt) return { ok: false, error: "Say what the clip should show. Chat was not called." };
  return { ok: true, url: poster(prompt), model: "local-free", engine: "local-free" };
}

export async function pollStudioVideo(_requestId?: string): Promise<StudioVideo> {
  return { ok: false, error: "Clips are made in the browser. Chat was not called." };
}
