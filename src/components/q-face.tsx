/* eslint-disable react-refresh/only-export-components */

import { useEffect, useRef } from "react";
import { setQSpeaking, stopListening } from "@/lib/qlink/mic";
import {
  bandsFromBytes,
  isNeuralVoice,
  mouthFromAnalyser,
  rankVoices,
  smoothMouth,
  speechChunks,
  type MouthShape,
} from "@/lib/qlink/voice";

const SRC_W = 1280;
const SRC_H = 720;

const PATCH = {
  open: { x: 530, y: 290, w: 260, h: 260 },
  ee: { x: 530, y: 290, w: 260, h: 260 },
  oo: { x: 530, y: 290, w: 260, h: 260 },
  blink: { x: 520, y: 190, w: 260, h: 110 },
} as const;

type Identity = { code: string; secret: string };

let preferredVoiceName = "";
let currentLang = "en-US";
let identityGetter: () => Identity | null = () => null;
const ttsCache = new Map<string, ArrayBuffer>();
let audioCtx: AudioContext | null = null;
let activeSource: AudioBufferSourceNode | null = null;
let mouthTarget: { shape: MouthShape; weight: number } = { shape: "closed", weight: 0 };

declare const puter: {
  ai?: {
    txt2speech?: (text: string, opts?: Record<string, unknown>) => Promise<HTMLAudioElement>;
  };
};

export function setQVoicePreference(name: string) {
  preferredVoiceName = name || "";
}

export function setQLang(lang: string) {
  currentLang = lang || "en-US";
}

export function setQIdentity(get: () => Identity | null) {
  identityGetter = get;
}

export function resumeQAudio() {
  const Ctx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}

function shapeFallback(text: string, index: number): { shape: MouthShape; weight: number } {
  const start = Math.max(0, text.lastIndexOf(" ", Math.max(0, index)) + 1);
  let end = text.indexOf(" ", Math.max(0, index));
  if (end < 0) end = text.length;
  const word = text.slice(start, end).toLowerCase();
  if (!word) return { shape: "closed", weight: 0 };
  if (/[a]/.test(word)) return { shape: "open", weight: 1 };
  if (/[ouw]/.test(word)) return { shape: "oo", weight: 0.9 };
  if (/[eiy]/.test(word)) return { shape: "ee", weight: 0.85 };
  if (/^[mbp]+$/i.test(word)) return { shape: "closed", weight: 0 };
  if (/[fv]/.test(word)) return { shape: "ee", weight: 0.4 };
  return { shape: "open", weight: 0.45 };
}

/** Free non-xAI Puter TTS. Speechify dominic_32 = deep authoritative male (matches typical agent voice setting). */
async function puterSpeak(line: string): Promise<boolean> {
  if (typeof puter === "undefined" || !puter.ai?.txt2speech) return false;
  try {
    const audioEl = await puter.ai.txt2speech(line, {
      provider: "speechify",
      voice: "dominic_32",
      model: "simba-3.2",
    });
    if (!audioEl) return false;
    const ctx = resumeQAudio();
    if (ctx && audioEl instanceof HTMLAudioElement) {
      try {
        const source = ctx.createMediaElementSource(audioEl);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        const time = new Uint8Array(analyser.fftSize);
        const freq = new Uint8Array(analyser.frequencyBinCount);
        await new Promise<void>((resolve) => {
          let raf = 0;
          const tick = () => {
            analyser.getByteTimeDomainData(time);
            analyser.getByteFrequencyData(freq);
            mouthTarget = mouthFromAnalyser(bandsFromBytes(time, freq));
            raf = requestAnimationFrame(tick);
          };
          audioEl.onended = () => {
            cancelAnimationFrame(raf);
            mouthTarget = { shape: "closed", weight: 0 };
            resolve();
          };
          audioEl.play().catch(() => resolve());
          tick();
        });
        return true;
      } catch {
        /* fall through to simple play */
      }
    }
    await new Promise<void>((resolve) => {
      audioEl.onended = () => resolve();
      audioEl.play().catch(() => resolve());
    });
    return true;
  } catch {
    return false;
  }
}

async function fetchTts(sentence: string): Promise<ArrayBuffer | null> {
  const cached = ttsCache.get(sentence);
  if (cached) return cached.slice(0);
  const id = identityGetter();
  if (!id) return null;
  try {
    const res = await fetch("/api/chat?op=tts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Nexus-Code": id.code,
        "X-Nexus-Secret": id.secret,
      },
      body: JSON.stringify({ text: sentence }),
    });
    const data = (await res.json().catch(() => ({}))) as { skipped?: boolean; audioBase64?: string };
    if (!res.ok || data.skipped || !data.audioBase64) return null;
    const bin = Uint8Array.from(atob(data.audioBase64), (c) => c.charCodeAt(0));
    if (ttsCache.size > 32) ttsCache.clear();
    ttsCache.set(sentence, bin.buffer);
    return bin.buffer.slice(0);
  } catch {
    return null;
  }
}

async function playBuffer(buf: ArrayBuffer): Promise<void> {
  const ctx = resumeQAudio();
  if (!ctx) throw new Error("no audio");
  if (ctx.state === "suspended") await ctx.resume();
  const audio = await ctx.decodeAudioData(buf.slice(0));
  const src = ctx.createBufferSource();
  src.buffer = audio;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  src.connect(analyser);
  analyser.connect(ctx.destination);
  activeSource = src;
  const time = new Uint8Array(analyser.fftSize);
  const freq = new Uint8Array(analyser.frequencyBinCount);
  await new Promise<void>((resolve) => {
    let raf = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(time);
      analyser.getByteFrequencyData(freq);
      mouthTarget = mouthFromAnalyser(bandsFromBytes(time, freq));
      raf = requestAnimationFrame(tick);
    };
    src.onended = () => {
      cancelAnimationFrame(raf);
      mouthTarget = { shape: "closed", weight: 0 };
      if (activeSource === src) activeSource = null;
      resolve();
    };
    src.start();
    tick();
  });
}

function browserSpeak(line: string): Promise<void> {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    if (!synth) {
      resolve();
      return;
    }
    const voices = synth.getVoices();
    const picked = rankVoices(
      voices.map((voice) => ({ name: voice.name, lang: voice.lang })),
      { lang: currentLang, preferredName: preferredVoiceName },
    );
    const neural = picked && isNeuralVoice(picked) ? voices.find((voice) => voice.name === picked.name) : null;
    const u = new SpeechSynthesisUtterance(line);
    u.lang = currentLang || neural?.lang || "en-US";
    u.rate = 1;
    u.pitch = 1;
    if (neural) u.voice = neural;
    u.onboundary = (event) => {
      if (neural) return;
      mouthTarget = shapeFallback(line, typeof event.charIndex === "number" ? event.charIndex : 0);
    };
    const done = () => {
      mouthTarget = { shape: "closed", weight: 0 };
      resolve();
    };
    u.onend = done;
    u.onerror = done;
    synth.cancel();
    synth.speak(u);
  });
}

/** Resolves when Q finishes speaking. The mic stays off until then. Prefers free Puter non-xAI voice. */
export function speakAsQ(text: string): Promise<void> {
  const chunks = speechChunks(text);
  if (!chunks.length) return Promise.resolve();
  stopListening();
  setQSpeaking(true);
  return (async () => {
    let ttsOk = true;
    try {
      for (const chunk of chunks) {
        if (await puterSpeak(chunk)) continue;
        if (ttsOk) {
          const audio = await fetchTts(chunk);
          if (audio) {
            try {
              await playBuffer(audio);
              continue;
            } catch {
              ttsOk = false;
            }
          } else ttsOk = false;
        }
        await browserSpeak(chunk);
      }
    } finally {
      setQSpeaking(false);
      mouthTarget = { shape: "closed", weight: 0 };
    }
  })();
}

export function stopQ() {
  try {
    activeSource?.stop();
  } catch {
    /* already ended */
  }
  activeSource = null;
  window.speechSynthesis?.cancel();
  setQSpeaking(false);
  mouthTarget = { shape: "closed", weight: 0 };
}

export function QFace() {
  const elRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const unlock = () => {
      resumeQAudio();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    const el = elRef.current;
    if (!el) return () => window.removeEventListener("pointerdown", unlock);
    const g = el.getContext("2d");
    if (!g) return () => window.removeEventListener("pointerdown", unlock);

    let raf = 0;
    let lastT = 0;
    const t0 = performance.now();
    const weights = { open: 0, ee: 0, oo: 0 };
    let blinkW = 0;
    let blinkStart = -1;
    let nextBlink = performance.now() + 2000;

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

    function frame(now: number) {
      raf = requestAnimationFrame(frame);
      if (!imgs.base || !g || !el) return;
      const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016;
      lastT = now;
      const t = (now - t0) / 1000;
      const mouth = mouthTarget;
      const tgt = { open: 0, ee: 0, oo: 0 };
      let amp = 0;
      if (mouth.shape !== "closed" && mouth.weight > 0) {
        tgt[mouth.shape] = mouth.weight;
        amp = mouth.weight;
      }
      (["open", "ee", "oo"] as const).forEach((k) => {
        weights[k] = smoothMouth(weights[k], tgt[k], dt);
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
      const nod = amp ? 0.6 * Math.sin(t * 5.3) * amp : 0;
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
      const drawW: Record<(typeof keys)[number], number> = { open: weights.open, ee: weights.ee, oo: weights.oo };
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

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointerdown", unlock);
      window.speechSynthesis?.removeEventListener?.("voiceschanged", onVoices);
    };
  }, []);

  return <canvas ref={elRef} className="h-full w-full" aria-label="Q" />;
}
