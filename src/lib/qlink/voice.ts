/** Speech text cleanup, voice ranking, and analyser mouth shapes. */

export type VoiceLike = { name: string; lang: string };
export type MouthShape = "closed" | "open" | "ee" | "oo";
export type BandSample = { rms: number; low: number; mid: number; high: number };

const NEURAL = [/natural/i, /online/i, /premium/i, /enhanced/i];
const DEMOTED = /Google UK English Male/i;
const FEMALE = /female|samantha|victoria|zira|aria|jenny|sara|karen|moira|tessa|fiona|susan|linda|heather|emma|amy|joanna|hazel|serena|martha/i;

export function stripSpeechMarkdown(text: string): string {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`>[\]|]/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function speechChunks(text: string): string[] {
  const clean = stripSpeechMarkdown(text);
  if (!clean) return [];
  const parts = clean.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    if (part.length <= 280) out.push(part);
    else {
      for (let i = 0; i < part.length; i += 280) out.push(part.slice(i, i + 280).trim());
    }
  }
  return out.filter(Boolean).slice(0, 12);
}

export function isNeuralVoice(voice: VoiceLike): boolean {
  return NEURAL.some((re) => re.test(voice.name)) && !DEMOTED.test(voice.name);
}

function voiceScore(voice: VoiceLike, preferredName?: string): number {
  let score = 0;
  if (preferredName && voice.name === preferredName) score += 100;
  if (isNeuralVoice(voice)) score += 50;
  if (DEMOTED.test(voice.name)) score -= 80;
  if (FEMALE.test(voice.name)) score -= 15;
  if (/\bmale\b|guy|daniel|charon|orus/i.test(voice.name)) score += 8;
  return score;
}

/** Neural voices first. Google UK English Male is demoted. Null means use plain speech. */
export function rankVoices(voices: VoiceLike[], opts: { lang?: string; preferredName?: string } = {}): VoiceLike | null {
  if (opts.preferredName) {
    const named = voices.find((voice) => voice.name === opts.preferredName);
    if (named) return named;
  }
  const lang = (opts.lang || "en").slice(0, 2).toLowerCase();
  const pool = voices.filter((voice) => voice.lang.toLowerCase().startsWith(lang) || /english/i.test(voice.name));
  const list = (pool.length ? pool : voices).filter((voice) => isNeuralVoice(voice));
  if (!list.length) return null;
  return list.slice().sort((a, b) => voiceScore(b, opts.preferredName) - voiceScore(a, opts.preferredName))[0] || null;
}

export function mouthFromAnalyser(sample: BandSample): { shape: MouthShape; weight: number } {
  const rms = Math.max(0, Math.min(1, sample.rms || 0));
  if (rms < 0.045) return { shape: "closed", weight: 0 };
  const low = Math.max(0, sample.low || 0);
  const mid = Math.max(0, sample.mid || 0);
  const high = Math.max(0, sample.high || 0);
  const sum = low + mid + high || 1;
  const lowShare = low / sum;
  const highShare = high / sum;
  const weight = Math.min(1, 0.35 + rms);
  if (highShare > 0.42 && highShare > lowShare) return { shape: "ee", weight };
  if (lowShare > 0.45 && lowShare > highShare) return { shape: "oo", weight };
  return { shape: "open", weight };
}

export function smoothMouth(prev: number, next: number, dt: number): number {
  const tau = next >= prev ? 0.05 : 0.08;
  const step = 1 - Math.exp(-Math.max(0, dt) / tau);
  return prev + (next - prev) * step;
}

export function bandsFromBytes(time: ArrayLike<number>, freq: ArrayLike<number>): BandSample {
  let sum = 0;
  const n = time.length || 1;
  for (let i = 0; i < time.length; i++) {
    const v = (Number(time[i]) - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / n);
  const bins = freq.length || 1;
  const third = Math.max(1, Math.floor(bins / 3));
  const avg = (from: number, to: number) => {
    let total = 0;
    const count = Math.max(1, to - from);
    for (let i = from; i < to && i < freq.length; i++) total += Number(freq[i]) / 255;
    return total / count;
  };
  return { rms, low: avg(0, third), mid: avg(third, third * 2), high: avg(third * 2, bins) };
}
