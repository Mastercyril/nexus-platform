import { useEffect, useRef } from "react";

const SRC_W = 1280;
const SRC_H = 720;

const PATCH = {
  open: { x: 530, y: 290, w: 260, h: 260 },
  ee: { x: 530, y: 290, w: 260, h: 260 },
  oo: { x: 530, y: 290, w: 260, h: 260 },
  blink: { x: 520, y: 190, w: 260, h: 110 },
} as const;

type Shape = "open" | "ee" | "oo";
type Viseme = { shape: Shape | null; weight: number; t0: number; t1: number };

const MALE_PREFER = [
  /Google UK English Male/i,
  /Microsoft (Guy|Andrew|Brian|Davis|Christopher|Eric|Roger|David|Mark)/i,
  /\bDaniel\b/i,
  /\bAlex\b/i,
  /\bFred\b/i,
  /English \(United States\) Male/i,
  /en-US-.*Male/i,
  /\bMale\b/i,
  /Microsoft George/i,
  /Google US English/i, // often neutral; still better than known female
];
const FEMALE = /female|samantha|victoria|zira|aria|jenny|sara|karen|moira|tessa|fiona|susan|linda|heather|emma|amy|joanna|karen|nicky|hazel|serena|martha/i;

let preferredVoiceName = "";

/** Prefer a male system voice by name (from Settings). */
export function setQVoicePreference(name: string) {
  preferredVoiceName = name || "";
}

function pickMaleVoice(): SpeechSynthesisVoice | null {
  const vs = window.speechSynthesis?.getVoices?.() || [];
  if (!vs.length) return null;
  if (preferredVoiceName) {
    const named = vs.find((v) => v.name === preferredVoiceName);
    if (named && !FEMALE.test(named.name)) return named;
  }
  const en = vs.filter((v) => /^en(-|_|\b)/i.test(v.lang) || /english/i.test(v.name));
  const pool = en.length ? en : vs;
  const notFemale = pool.filter((v) => !FEMALE.test(v.name));
  for (const re of MALE_PREFER) {
    const hit = notFemale.find((v) => re.test(v.name));
    if (hit) return hit;
  }
  // Prefer names containing Male or Guy
  const explicit = notFemale.find((v) => /male|guy|daniel|david|mark|alex|fred|george|brian/i.test(v.name));
  if (explicit) return explicit;
  return notFemale[0] || pool[0] || null;
}

function clean(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`>[\]|]/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
}

/** Build time-based visemes so lips track estimated speech duration. */
function buildVisemes(text: string, durationSec: number): Viseme[] {
  const s = text.toLowerCase();
  const raw: { shape: Shape | null; weight: number }[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const n = s[i + 1] || "";
    if (c === "a") raw.push({ shape: "open", weight: 1 });
    else if (c === "o") raw.push({ shape: "oo", weight: n === "w" ? 1 : 0.9 });
    else if (c === "u" || c === "w" || c === "q") raw.push({ shape: "oo", weight: 0.85 });
    else if (c === "e" || c === "i" || c === "y") raw.push({ shape: "ee", weight: 0.95 });
    else if ("mbp".includes(c)) raw.push({ shape: null, weight: 0 });
    else if (c === "f" || c === "v") raw.push({ shape: "ee", weight: 0.4 });
    else if (/[a-z0-9]/.test(c)) raw.push({ shape: "open", weight: 0.35 });
    else if (/[.,!?;:]/.test(c)) {
      raw.push({ shape: null, weight: 0 }, { shape: null, weight: 0 });
    } else raw.push({ shape: null, weight: 0 });
  }
  if (!raw.length) return [];
  const dur = Math.max(0.4, durationSec);
  const step = dur / raw.length;
  return raw.map((r, i) => ({
    shape: r.shape,
    weight: r.weight,
    t0: i * step,
    t1: (i + 1) * step,
  }));
}

type SpeakHandler = (text: string) => void;
let bound: SpeakHandler | null = null;
let queued = "";
let resumeTimer: number | null = null;

function keepSpeechAlive() {
  // Chrome pauses TTS when the tab is quiet; nudge it while speaking.
  if (resumeTimer != null) return;
  resumeTimer = window.setInterval(() => {
    if (!window.speechSynthesis) return;
    if (window.speechSynthesis.speaking && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
    if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
      if (resumeTimer != null) {
        window.clearInterval(resumeTimer);
        resumeTimer = null;
      }
    }
  }, 250);
}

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
  if (resumeTimer != null) {
    window.clearInterval(resumeTimer);
    resumeTimer = null;
  }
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
    let blinkStart = -1;
    let nextBlink = performance.now() + 2000;
    let speaking: { visemes: Viseme[]; tStart: number; duration: number } | null = null;

    const sources = {
      base: "/face/q-base.jpg",
      open: "/face/q-open.webp",
      ee: "/face/q-ee.webp",
      oo: "/face/q-oo.webp",
      blink: "/face/q-blink.webp",
    } as const;
    const imgs: Partial<Record<keyof typeof sources, HTMLImageElement>> = {};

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

    // Warm voices list early (async on many browsers)
    window.speechSynthesis?.getVoices?.();
    const onVoices = () => window.speechSynthesis?.getVoices?.();
    window.speechSynthesis?.addEventListener?.("voiceschanged", onVoices);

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
        const elapsed = (now - speaking.tStart) / 1000;
        if (elapsed > speaking.duration + 0.15) {
          speaking = null;
        } else {
          for (const v of speaking.visemes) {
            if (elapsed >= v.t0 && elapsed < v.t1 && v.shape) {
              const mid = (v.t0 + v.t1) / 2;
              const span = Math.max(0.02, (v.t1 - v.t0) / 2);
              const envelope = 1 - Math.min(1, Math.abs(elapsed - mid) / span);
              const w = v.weight * (0.55 + 0.45 * envelope);
              tgt[v.shape] = Math.max(tgt[v.shape], w);
              amp = Math.max(amp, w);
            }
          }
          // Idle micro-movement while speaking so mouth never freezes mid-sentence
          if (amp < 0.08) {
            tgt.open = 0.12 + 0.08 * Math.sin(elapsed * 18);
            amp = tgt.open;
          }
        }
      }

      (["open", "ee", "oo"] as const).forEach((k) => {
        const goal = tgt[k];
        weights[k] = ease(weights[k], goal, dt, goal >= weights[k] ? 0.04 : 0.055);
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
      const sy = 1.4 * Math.sin(t * 0.29) + nod;
      const cx = W / 2 + sx * s;
      const cy = H / 2 + sy * s;

      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, W, H);
      g.fillStyle = "#05060a";
      g.fillRect(0, 0, W, H);
      g.setTransform(s * breath, 0, 0, s * breath, cx - (SRC_W / 2) * s * breath, cy - (SRC_H / 2) * s * breath);
      g.drawImage(imgs.base, 0, 0);

      const keys = ["open", "ee", "oo"] as const;
      const drawW: Record<(typeof keys)[number], number> = {
        open: weights.open,
        ee: weights.ee,
        oo: weights.oo,
      };
      let Wsum = drawW.open + drawW.ee + drawW.oo;
      if (Wsum > 1) {
        keys.forEach((k) => {
          drawW[k] /= Wsum;
        });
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

      // ~14 chars/sec for male rate 0.95; clamp duration
      const estSec = Math.max(0.8, Math.min(45, line.length / 13.5));
      const voice = pickMaleVoice();
      const u = new SpeechSynthesisUtterance(line);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang || "en-US";
      } else {
        u.lang = "en-US";
      }
      u.rate = 0.95;
      u.pitch = 0.82; // lower = more male
      u.volume = 1;

      const startMouth = (dur: number) => {
        speaking = {
          visemes: buildVisemes(line, dur),
          tStart: performance.now(),
          duration: dur,
        };
      };

      // Start mouth slightly before audio if onstart is delayed
      const kick = window.setTimeout(() => startMouth(estSec), 120);

      u.onstart = () => {
        window.clearTimeout(kick);
        startMouth(estSec);
        keepSpeechAlive();
      };
      u.onboundary = (e) => {
        if (!speaking || e.name === "sentence") return;
        // Re-anchor timeline to actual spoken position
        const frac = Math.min(0.98, Math.max(0, e.charIndex / Math.max(1, line.length)));
        speaking.tStart = performance.now() - frac * speaking.duration * 1000;
      };
      u.onend = () => {
        speaking = null;
      };
      u.onerror = () => {
        speaking = null;
      };

      // Chrome: need cancel + speak on user-gesture path; face open counts after click
      window.speechSynthesis?.speak(u);
      keepSpeechAlive();
    }

    bound = talk;
    if (queued) {
      const line = queued;
      queued = "";
      talk(line);
    }

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.speechSynthesis?.removeEventListener?.("voiceschanged", onVoices);
      window.speechSynthesis?.cancel();
      if (resumeTimer != null) {
        window.clearInterval(resumeTimer);
        resumeTimer = null;
      }
      if (bound === talk) bound = null;
    };
  }, []);

  return <canvas ref={elRef} className="h-full w-full" aria-label="Q" />;
}
