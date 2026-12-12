import type { AspectRatioOption, GeneratedImageItem, MotionVideoProject } from "./types";

type ChamberSdk = {
  auth: { isSignedIn: () => boolean; signIn: () => Promise<unknown> };
  ai: {
    txt2img: (prompt: string, options?: Record<string, unknown>) => Promise<HTMLImageElement | string>;
    txt2vid: (prompt: string, options?: Record<string, unknown>) => Promise<HTMLVideoElement | string>;
  };
};

const SDK_URL = "https://js.puter.com/v2/";
const VIDEO_MODEL = "togetherai:wan-ai/wan2.7-t2v";

let sdkPromise: Promise<ChamberSdk> | null = null;

function sdkGlobal(): ChamberSdk | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { puter?: ChamberSdk }).puter || null;
}

function loadSdk(): Promise<ChamberSdk> {
  const ready = sdkGlobal();
  if (ready) return Promise.resolve(ready);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = () => {
      const loaded = sdkGlobal();
      if (loaded) resolve(loaded);
      else {
        sdkPromise = null;
        reject(new Error("Chamber could not start the media engine."));
      }
    };
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error("Chamber could not load the media engine."));
    };
    document.head.appendChild(script);
  });
  return sdkPromise;
}

function errorText(error: unknown) {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  try {
    return JSON.stringify(error ?? "");
  } catch {
    return "";
  }
}

function isCredit(error: unknown) {
  return /402|insufficient|credit|quota|billing|payment required/i.test(errorText(error));
}

function askToSignIn(): Promise<boolean> {
  return new Promise((resolve) => {
    const root = document.createElement("div");
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.style.cssText = "position:fixed;inset:0;z-index:80;display:grid;place-items:center;background:rgba(0,0,0,.62);padding:24px;";
    root.innerHTML = `
      <div style="max-width:420px;background:#121722;color:#f1f5f9;border:1px solid #1e2636;border-radius:16px;padding:22px;font:15px/1.45 Inter,system-ui,sans-serif;">
        <h2 style="margin:0 0 8px;font-size:18px;">Chamber sign-in</h2>
        <p style="margin:0 0 16px;color:#94a3b8;">Chamber needs a free sign-in before the first picture or clip. Your allowance covers it. Chamber does not send a key.</p>
        <div style="display:flex;gap:8px;justify-content:flex-end;">
          <button type="button" data-act="no" style="background:#0b0e14;color:#e2e8f0;border:1px solid #253044;border-radius:8px;padding:8px 12px;cursor:pointer;">Not now</button>
          <button type="button" data-act="yes" style="background:#f59e0b;color:#0f172a;border:0;border-radius:8px;padding:8px 12px;font-weight:700;cursor:pointer;">Continue</button>
        </div>
      </div>`;
    const done = (yes: boolean) => {
      root.remove();
      resolve(yes);
    };
    root.addEventListener("click", (event) => {
      const act = (event.target as HTMLElement | null)?.getAttribute?.("data-act");
      if (act === "yes") done(true);
      if (act === "no") done(false);
    });
    document.body.appendChild(root);
  });
}

async function ensureSignedIn() {
  const sdk = await loadSdk();
  if (sdk.auth.isSignedIn()) return sdk;
  const yes = await askToSignIn();
  if (!yes) throw new Error("CANCELLED");
  await sdk.auth.signIn();
  return sdk;
}

function sizeFor(aspect: string) {
  if (aspect === "1:1") return { width: 1024, height: 1024 };
  if (aspect === "9:16") return { width: 720, height: 1280 };
  if (aspect === "4:3") return { width: 1200, height: 900 };
  return { width: 1280, height: 720 };
}

function mediaUrl(value: HTMLImageElement | HTMLVideoElement | string) {
  if (typeof value === "string") return value;
  return value?.src || "";
}

const PREVIEW_NOTE = "Animated preview — Chamber credits were not enough for a real image.";
const CLIP_NOTE = "Animated preview — Chamber credits were not enough for a real clip.";

export function animatedPreviewSvg(prompt: string, aspect: AspectRatioOption): string {
  const { width, height } = sizeFor(aspect);
  const safe = prompt.replace(/[<>&]/g, " ").slice(0, 80);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0B0E14">
          <animate attributeName="stop-color" values="#0B0E14;#1a2744;#0B0E14" dur="6s" repeatCount="indefinite"/>
        </stop>
        <stop offset="100%" stop-color="#3a2a12"/>
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#sky)"/>
    <circle cx="${width * 0.7}" cy="${height * 0.32}" r="${Math.min(width, height) * 0.12}" fill="#F59E0B" opacity="0.85">
      <animate attributeName="cy" values="${height * 0.3};${height * 0.34};${height * 0.3}" dur="5s" repeatCount="indefinite"/>
    </circle>
    <text x="48" y="${height - 120}" fill="#F8FAFC" font-size="42" font-family="Inter,sans-serif">Animated preview</text>
    <text x="48" y="${height - 72}" fill="#FBBF24" font-size="24" font-family="Inter,sans-serif">${PREVIEW_NOTE}</text>
    <text x="48" y="${height - 36}" fill="#94A3B8" font-size="20" font-family="Inter,sans-serif">${safe}</text>
  </svg>`;
}

function previewImage(prompt: string, style: string, aspectRatio: AspectRatioOption): GeneratedImageItem {
  return {
    id: `img_${Date.now().toString(36)}`,
    title: "Animated preview",
    prompt,
    style,
    aspectRatio,
    createdAt: new Date().toISOString(),
    kind: "svg",
    svgCode: animatedPreviewSvg(prompt, aspectRatio),
    palette: ["#0B0E14", "#1a2744", "#F59E0B", "#F8FAFC"],
    compositionNotes: PREVIEW_NOTE,
  };
}

export async function generateChamberImage(prompt: string, style: string, aspectRatio: AspectRatioOption): Promise<GeneratedImageItem> {
  const size = sizeFor(aspectRatio);
  try {
    const sdk = await ensureSignedIn();
    const made = await sdk.ai.txt2img(`${style}. ${prompt}`.slice(0, 1800), size);
    const imageUrl = mediaUrl(made);
    if (!imageUrl) return previewImage(prompt, style, aspectRatio);
    return {
      id: `img_${Date.now().toString(36)}`,
      title: prompt.split(/\s+/).slice(0, 5).join(" ") || "Chamber image",
      prompt,
      style,
      aspectRatio,
      createdAt: new Date().toISOString(),
      kind: "raster",
      imageUrl,
      palette: ["#0B0E14", "#F59E0B"],
      compositionNotes: "Chamber image",
    };
  } catch (error) {
    if (errorText(error) === "CANCELLED") throw new Error("Sign-in cancelled. Nothing was generated.");
    if (isCredit(error)) return previewImage(prompt, style, aspectRatio);
    throw new Error("Chamber could not make that image.");
  }
}

export function previewVideo(prompt: string, style: string, aspectRatio: "16:9" | "9:16" | "1:1", durationSec: number): MotionVideoProject & { previewLabel: string } {
  const sceneSec = Math.max(2, Math.round(durationSec / 3));
  return {
    id: `vid_${Date.now().toString(36)}`,
    title: "Animated preview",
    prompt,
    style,
    aspectRatio,
    totalDurationSec: sceneSec * 3,
    bpm: 96,
    mood: "Chamber preview",
    createdAt: new Date().toISOString(),
    directorNotes: CLIP_NOTE,
    previewLabel: CLIP_NOTE,
    scenes: [
      { id: "s1", title: "Horizon", caption: prompt.slice(0, 80), durationSec: sceneSec, skyTop: "#0B101D", skyBottom: "#2B2118", accentColor: "#F59E0B", secondaryColor: "#38BDF8", cameraMove: "pan-right", motif: "terrain", particleDensity: 0.5, energyLevel: 0.4 },
      { id: "s2", title: "Rings", caption: "Chamber preview", durationSec: sceneSec, skyTop: "#0A0F1A", skyBottom: "#16253A", accentColor: "#38BDF8", secondaryColor: "#F59E0B", cameraMove: "orbit", motif: "orbital", particleDensity: 0.7, energyLevel: 0.7 },
      { id: "s3", title: "Lock", caption: CLIP_NOTE, durationSec: sceneSec, skyTop: "#0E1117", skyBottom: "#271E14", accentColor: "#FBBF24", secondaryColor: "#E2E8F0", cameraMove: "zoom-in", motif: "monolith", particleDensity: 0.6, energyLevel: 0.8 },
    ],
  };
}

export async function generateChamberVideo(
  prompt: string,
  style: string,
  aspectRatio: "16:9" | "9:16" | "1:1",
  durationSec: number,
): Promise<MotionVideoProject & { videoUrl?: string; previewLabel?: string }> {
  try {
    const sdk = await ensureSignedIn();
    const made = await sdk.ai.txt2vid(`${style}. ${prompt}`.slice(0, 1800), { model: VIDEO_MODEL });
    const videoUrl = mediaUrl(made);
    if (!videoUrl) return previewVideo(prompt, style, aspectRatio, durationSec);
    const project = previewVideo(prompt, style, aspectRatio, durationSec);
    return {
      ...project,
      title: prompt.split(/\s+/).slice(0, 5).join(" ") || "Chamber clip",
      videoUrl,
      previewLabel: "",
      directorNotes: "Chamber clip",
      mood: style,
    };
  } catch (error) {
    if (errorText(error) === "CANCELLED") throw new Error("Sign-in cancelled. Nothing was generated.");
    if (isCredit(error)) return previewVideo(prompt, style, aspectRatio, durationSec);
    throw new Error("Chamber could not make that clip.");
  }
}
