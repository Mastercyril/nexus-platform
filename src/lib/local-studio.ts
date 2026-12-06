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

export async function freeClip(prompt: string): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof MediaRecorder === "undefined" || !canvas.captureStream) {
    throw new Error("This browser cannot record a clip. Chat was not called.");
  }
  const h = hash(prompt || "clip");
  const stream = canvas.captureStream(12);
  const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
    ? "video/webm;codecs=vp9"
    : MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
      ? "video/webm;codecs=vp8"
      : "video/webm";
  const rec = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  rec.ondataavailable = (ev) => {
    if (ev.data.size) chunks.push(ev.data);
  };
  const done = new Promise<string>((resolve, reject) => {
    rec.onerror = () => reject(new Error("Clip did not finish. Chat was not called."));
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: mime });
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Clip did not finish. Chat was not called."));
      reader.readAsDataURL(blob);
    };
  });
  rec.start(200);
  const t0 = performance.now();
  await new Promise<void>((resolve) => {
    const frame = (now: number) => {
      const t = (now - t0) / 1000;
      const bg = ctx.createLinearGradient(0, 0, 640, 360);
      bg.addColorStop(0, `hsl(${hue(h + t * 40)} 55% 16%)`);
      bg.addColorStop(1, `hsl(${hue((h >> 2) + t * 20)} 70% 32%)`);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 640, 360);
      for (let i = 0; i < 8; i++) {
        const x = ((h % 500) + i * 90 + t * (40 + i * 12)) % 740 - 40;
        const y = 40 + ((h >> i) % 220) + Math.sin(t * 2 + i) * 24;
        ctx.beginPath();
        ctx.fillStyle = `hsla(${hue(h + i * 28)} 80% 62% / 0.8)`;
        ctx.arc(x, y, 18 + (i % 4) * 8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "rgba(6,6,14,0.5)";
      ctx.fillRect(24, 270, 592, 68);
      ctx.fillStyle = "#f4f1ff";
      ctx.font = "600 22px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText((prompt || "Nexus").slice(0, 42), 40, 312);
      if (t >= 4) {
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
