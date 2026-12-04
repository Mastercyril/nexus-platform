/** Q-Token codec. Same formulas as the Chamber qtoken.js analog. Not a live hardware job. */
const PI = Math.PI;
const DEFAULT_GF = 1.058;

function hashBits(str: string): number[] {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bits: number[] = [];
  let x = h >>> 0;
  for (let i = 0; i < 16; i++) {
    bits.push((x >> (i % 32)) & 1);
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
  }
  return bits;
}

function theta(bit: number, g: number) {
  return bit * (PI / 2) + g * (PI / 8);
}

function qsamG(i: number, n: number) {
  const w = (i + 1) / Math.max(n, 1);
  return 1 / (w * w + 0.1);
}

function decodeBit(th: number, g: number) {
  return (th - g * (PI / 8)) / (PI / 2) < 0.5 ? 0 : 1;
}

export type QToken = {
  text: string;
  bits: number[];
  thetas: number[];
  gFactors: number[];
  decoded: number[];
  p1: number[];
  qasm: string;
};

export function encodeQToken(text: string, mode: "codex" | "qsam" = "codex"): QToken[] {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const src = words.length ? words : [""];
  return src.map((word) => {
    const bits = /^[01]+$/.test(word) ? word.split("").map(Number) : hashBits(word);
    const n = bits.length;
    const gFactors = mode === "qsam" ? bits.map((_, i) => qsamG(i, n)) : bits.map(() => DEFAULT_GF);
    const thetas = bits.map((b, i) => theta(b, gFactors[i]));
    const lines = [
      "OPENQASM 2.0;",
      'include "qelib1.inc";',
      `qreg q[${n}];`,
      `creg c[${n}];`,
      "// NOT A LIVE IBM JOB — 13th Chamber analog",
      ...thetas.map((t, i) => `ry(${t.toFixed(8)}) q[${i}];`),
      "measure q -> c;",
    ];
    return {
      text: word,
      bits,
      thetas,
      gFactors,
      decoded: thetas.map((t, i) => decodeBit(t, gFactors[i])),
      p1: thetas.map((t) => Math.sin(t / 2) ** 2),
      qasm: lines.join("\n"),
    };
  });
}

export function qasOf(tokens: QToken[]) {
  if (!tokens.length) return 0;
  const fid =
    tokens.reduce((s, t) => {
      const p1 = t.p1.reduce((a, b) => a + b, 0) / t.p1.length;
      return s + Math.max(0, 1 - Math.abs(p1 - 0.5));
    }, 0) / tokens.length;
  return Math.max(0, Math.min(1, 0.45 * fid + 0.25 * 0.8 + 0.3 * 0.918));
}
