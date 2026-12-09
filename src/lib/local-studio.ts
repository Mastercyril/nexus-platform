/** Free picture and clip helpers. No API keys, no xAI, no gateway. */

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hue(n: number) {
  return n % 360;
}

export function canvasPoster(prompt: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Picture could not be drawn here.");
  const h = hash(prompt || "nexus");
  const a = hue(h);
  const b = hue(h >> 3);
  const g = ctx.createLinearGradient(0, 0, 1024, 1024);
  g.addColorStop(0, `hsl(${a} 62% 18%)`);
  g.addColorStop(1, `hsl(${b} 70% 38%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 18; i++) {
    const x = (hash(prompt + i) % 900) + 40;
    const y = (hash(prompt + "y" + i) % 700) + 40;
    const r = 30 + (hash(prompt + "r" + i) % 140);
    ctx.beginPath();
    ctx.fillStyle = `hsla(${hue(a + i * 18)} 80% 62% / 0.35)`;
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(8,8,16,0.55)";
  ctx.fillRect(48, 760, 928, 210);
  ctx.fillStyle = "#f4f1ff";
  ctx.font = "600 42px ui-sans-serif, system-ui, sans-serif";
  const words = (prompt || "Nexus").slice(0, 180).split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (next.length > 32) {
      if (line) lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  lines.slice(0, 3).forEach((ln, i) => ctx.fillText(ln, 72, 830 + i * 52));
  return canvas.toDataURL("image/jpeg", 0.86);
}

export async function freeImage(prompt: string): Promise<string> {
  const q = prompt.trim().slice(0, 400);
  const remote = `https://image.pollinations.ai/prompt/${encodeURIComponent(q)}?width=1024&height=1024&nologo=true&model=flux`;
  try {
    const res = await fetch(remote, { signal: AbortSignal.timeout(25000) });
    if (!res.ok) return canvasPoster(q);
    const blob = await res.blob();
    if (!blob.type.startsWith("image/") || blob.size < 800) return canvasPoster(q);
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("picture"));
      reader.readAsDataURL(blob);
    });
  } catch {
    return canvasPoster(q);
  }
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("picture"));
    img.src = src;
  });
}

function videoMime() {
  const candidates = [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4;codecs=avc1.4D401E",
    "video/mp4;codecs=avc1",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  for (const mime of candidates) {
    try {
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      /* try the next container */
    }
  }
  return "video/webm";
}

/** Animate the generated still (Ken Burns plus a slow parallax layer) and record it. */
export async function freeClip(prompt: string): Promise<string> {
  const still = await freeImage(prompt);
  const img = await loadImage(still);
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof MediaRecorder === "undefined" || !canvas.captureStream) {
    throw new Error("This browser cannot record a clip. Chat was not called.");
  }
  const mime = videoMime();
  const stream = canvas.captureStream(24);
  const rec = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  rec.ondataavailable = (ev) => {
    if (ev.data.size) chunks.push(ev.data);
  };
  const done = new Promise<string>((resolve, reject) => {
    rec.onerror = () => reject(new Error("Clip did not finish. Chat was not called."));
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: mime.split(";")[0] || mime });
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Clip did not finish. Chat was not called."));
      reader.readAsDataURL(blob);
    };
  });
  rec.start(200);
  const t0 = performance.now();
  const seconds = 5;
  await new Promise<void>((resolve) => {
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / (seconds * 1000));
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const zoom = 1.02 + 0.16 * ease;
      const panX = (ease - 0.35) * canvas.width * 0.08;
      const panY = (0.5 - ease) * canvas.height * 0.05;
      ctx.fillStyle = "#07070d";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(canvas.width / 2 + panX, canvas.height / 2 + panY);
      ctx.scale(zoom, zoom);
      ctx.drawImage(img, -canvas.width / 2, -canvas.height / 2, canvas.width, canvas.height);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.translate(-panX * 1.6, panY * 0.4);
      const haze = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      haze.addColorStop(0, "rgba(126,224,198,0.0)");
      haze.addColorStop(0.45, "rgba(126,224,198,0.35)");
      haze.addColorStop(1, "rgba(8,10,18,0.0)");
      ctx.fillStyle = haze;
      ctx.fillRect(-40, canvas.height * 0.35, canvas.width + 80, canvas.height * 0.28);
      ctx.restore();
      ctx.fillStyle = "rgba(6,6,14,0.45)";
      ctx.fillRect(36, canvas.height - 92, canvas.width - 72, 60);
      ctx.fillStyle = "#f4f1ff";
      ctx.font = "600 28px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText((prompt || "Nexus").slice(0, 64), 56, canvas.height - 52);
      if (t >= 1) {
        rec.stop();
        resolve();
        return;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  return done;
}
