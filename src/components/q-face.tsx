import { useEffect, useRef } from "react";

const SRC_W = 1280;
const SRC_H = 720;
const FOCUS_X = 655;
const FOCUS_Y = 360;
const PATCH = {
  open: { x: 530, y: 290, w: 260, h: 260 },
  ee: { x: 530, y: 290, w: 260, h: 260 },
  oo: { x: 530, y: 290, w: 260, h: 260 },
  blink: { x: 520, y: 190, w: 260, h: 110 },
} as const;

type Shape = "open" | "ee" | "oo";
type Viseme = [Shape, number] | null;

const MALE = [
  /Google UK English Male/i,
  /Microsoft (Guy|Andrew|Brian|Davis|Christopher|Eric|Roger)/i,
  /\bDaniel\b/i,
  /Microsoft (David|Mark)/i,
  /\bAlex\b/i,
  /\bFred\b/i,
  /\bMale\b/i,
];
const FEMALE = /female|samantha|victoria|zira|aria|jenny|sara|karen|moira|tessa|fiona|susan|linda|heather|emma|amy|joanna/i;

function maleVoice() {
  const vs = window.speechSynthesis?.getVoices?.() || [];
  const en = vs.filter((v) => /^en/i.test(v.lang) && !FEMALE.test(v.name));
  for (const re of MALE) {
    const hit = en.find((v) => re.test(v.name));
    if (hit) return hit;
  }
  return en[0] || vs.find((v) => !FEMALE.test(v.name)) || null;
}

function visemes(text: string): Viseme[] {
  const out: Viseme[] = [];
  const s = text.toLowerCase();
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const n = s[i + 1] || "";
    if (c === "a") out.push(["open", 1]);
    else if (c === "o") out.push(["oo", n === "w" ? 1 : 0.9]);
    else if (c === "u" || c === "w" || c === "q") out.push(["oo", 0.8]);
    else if (c === "e" || c === "i" || c === "y") out.push(["ee", 0.95]);
    else if ("mbp".includes(c)) out.push(null);
    else if (c === "f" || c === "v") out.push(["ee", 0.45]);
    else if (/[a-z0-9]/.test(c)) out.push(["open", 0.35]);
    else if (/[.,!?;:]/.test(c)) out.push(null, null, null);
    else out.push(null);
  }
  return out;
}

function clean(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`>/[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

type SpeakHandler = (text: string) => void;
let bound: SpeakHandler | null = null;
let queued = "";

/** Speak through the open face so the mouth tracks the male voice. */
export function speakAsQ(text: string) {
  const line = clean(text);
  if (!line) return;
  if (bound) bound(line);
  else queued = line;
}

export function stopQ() {
  queued = "";
  window.speechSynthesis?.cancel();
  bound?.("");
}

export function QFace() {
  const elRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const g = el.getContext("2d");
    if (!g) return;
    let alive = true;
    let raf = 0;
    let lastT = 0;
    const t0 = performance.now();
    const weights = { open: 0, ee: 0, oo: 0 };
    let blinkW = 0;
    let nextBlink = performance.now() + 1200;
    let blinkStart = -1;
    let speaking: { chars: Viseme[]; cps: number; startChar: number; tStart: number } | null = null;
    let utt: SpeechSynthesisUtterance | null = null;

    const imgs: Partial<Record<"base" | Shape | "blink", HTMLImageElement>> = {};
    const baseUrl = import.meta.env.BASE_URL || "/";
    const sources = {
      base: `${baseUrl}face/q-base.jpg`,
      open: `${baseUrl}face/q-open.webp`,
      ee: `${baseUrl}face/q-ee.webp`,
      oo: `${baseUrl}face/q-oo.webp`,
      blink: `${baseUrl}face/q-blink.webp`,
    } as const;

    function load(src: string) {
      return new Promise<HTMLImageElement>((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = () => rej(new Error("face frame missing"));
        img.src = src;
      });
    }

    void Promise.all(
      (Object.keys(sources) as (keyof typeof sources)[]).map(async (k) => {
        imgs[k] = await load(sources[k]);
      }),
    ).catch(() => {});

    function resize() {
      if (!el) return;
      const r = el.getBoundingClientRect();
      const d = Math.min(window.devicePixelRatio || 1, 2);
      el.width = Math.max(1, Math.round(r.width * d));
      el.height = Math.max(1, Math.round(r.height * d));
    }
    resize();
    window.addEventListener("resize", resize);

    function ease(cur: number, tgt: number, dt: number, tau: number) {
      return cur + (tgt - cur) * (1 - Math.exp(-dt / tau));
    }

    function frame(now: number) {
      raf = requestAnimationFrame(frame);
      if (!imgs.base || !g || !el) return;
      const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016;
      lastT = now;
      const t = (now - t0) / 1000;
      const tgt = { open: 0, ee: 0, oo: 0 };
      let amp = 0;
      if (speaking) {
        const pos = speaking.startChar + ((now - speaking.tStart) / 1000) * speaking.cps;
        const i = Math.max(0, Math.min(speaking.chars.length - 1, Math.floor(pos)));
        const v = speaking.chars[i];
        const jit = 0.9 + 0.1 * Math.sin(now / 31 + i);
        if (v) {
          tgt[v[0]] = v[1] * jit;
          amp = v[1];
        }
      }
      (["open", "ee", "oo"] as const).forEach((k) => {
        const goal = tgt[k];
        weights[k] = ease(weights[k], goal, dt, goal >= weights[k] ? 0.045 : 0.06);
      });
      if (now > nextBlink && blinkStart < 0) blinkStart = now;
      if (blinkStart >= 0) {
        const bt = (now - blinkStart) / 1000;
        blinkW = bt < 0.06 ? bt / 0.06 : bt < 0.12 ? 1 : bt < 0.2 ? 1 - (bt - 0.12) / 0.08 : 0;
        if (bt >= 0.2) {
          blinkStart = -1;
          blinkW = 0;
          nextBlink = now + 2500 + Math.random() * 3500;
        }
      }
      const W = el.width;
      const H = el.height;
      let s = Math.max(W / SRC_W, H / SRC_H);
      if (W / H < 1) s = Math.max(s, (H * 0.95) / SRC_H);
      const breath = 1 + 0.004 * Math.sin(t * 1.6);
      const nod = speaking ? 0.6 * Math.sin(t * 5.3) * amp : 0;
      const sx = 2.2 * Math.sin(t * 0.37) + 1.1 * Math.sin(t * 0.91);
      const sy = 1.6 * Math.sin(t * 0.43 + 1) + nod;
      const rot = (0.35 * Math.sin(t * 0.29) + 0.15 * Math.sin(t * 0.83)) * (Math.PI / 180);
      const sc = s * breath * 1.02;
      let dx = W / 2 - FOCUS_X * sc;
      let dy = H / 2 - FOCUS_Y * sc;
      dx = Math.min(0, Math.max(W - SRC_W * sc, dx));
      dy = Math.min(0, Math.max(H - SRC_H * sc, dy));
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = "#0b0d12";
      g.fillRect(0, 0, W, H);
      g.translate(W / 2, H / 2);
      g.rotate(rot);
      g.translate(-W / 2 + sx * sc, -H / 2 + sy * sc);
      g.translate(dx, dy);
      g.scale(sc, sc);
      g.drawImage(imgs.base, 0, 0);
      const drawW = { open: weights.open, ee: weights.ee, oo: weights.oo };
      const keys: Shape[] = ["ee", "oo", "open"];
      let Wsum = keys.reduce((a, k) => a + drawW[k], 0);
      if (Wsum > 1) {
        keys.forEach((k) => (drawW[k] /= Wsum));
        Wsum = 1;
      }
      let T = 1 - Wsum;
      for (const k of keys) {
        const w = drawW[k];
        if (w < 0.01 || !imgs[k]) continue;
        T += w;
        const p = PATCH[k];
        g.globalAlpha = Math.min(1, w / T);
        g.drawImage(imgs[k], p.x, p.y, p.w, p.h);
      }
      if (blinkW > 0.01 && imgs.blink) {
        const b = PATCH.blink;
        g.globalAlpha = blinkW;
        g.drawImage(imgs.blink, b.x, b.y, b.w, b.h);
      }
      g.globalAlpha = 1;
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    raf = requestAnimationFrame(frame);

    function talk(line: string) {
      if (!alive) return;
      window.speechSynthesis?.cancel();
      if (!line) {
        speaking = null;
        return;
      }
      const chars = visemes(line);
      const voice = maleVoice();
      const u = new SpeechSynthesisUtterance(line);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang || "en-US";
      } else u.lang = "en-US";
      u.rate = 1;
      u.pitch = 0.92;
      const begin = () => {
        speaking = { chars, cps: 13.2, startChar: 0, tStart: performance.now() };
      };
      const kick = window.setTimeout(begin, 280);
      u.onstart = () => {
        window.clearTimeout(kick);
        begin();
      };
      u.onboundary = (e) => {
        if (!speaking || e.name === "sentence") return;
        const now = performance.now();
        const el = (now - speaking.tStart) / 1000;
        if (e.charIndex > 2 && el > 0.12) {
          const measured = (e.charIndex - speaking.startChar) / el;
          speaking.cps = Math.max(8, Math.min(22, measured * 0.65 + speaking.cps * 0.35));
        }
        speaking.startChar = e.charIndex;
        speaking.tStart = now;
      };
      u.onend = () => {
        speaking = null;
      };
      u.onerror = () => {
        speaking = null;
      };
      utt = u;
      window.speechSynthesis?.speak(u);
    }
    bound = talk;
    if (queued) {
      const line = queued;
      queued = "";
      talk(line);
    }
    window.speechSynthesis?.addEventListener?.("voiceschanged", () => maleVoice());

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.speechSynthesis?.cancel();
      if (bound === talk) bound = null;
      utt = null;
    };
  }, []);

  return <canvas ref={elRef} className="h-full w-full" aria-label="Q" />;
}
