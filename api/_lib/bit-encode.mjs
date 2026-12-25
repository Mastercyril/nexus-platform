// @ts-nocheck
/**
 * Deterministic QLink / QSAM bit-to-angle encoding.
 * theta_i = bit_i * pi/2 + g * pi/8
 * QLink default g = 1.058. QSAM uses g_i = 1/(w_i^2 + 0.1), w_i = (i+1)/n.
 */

const PI = Math.PI;
export const QLINK_GF = 1.058;

function qsamG(i, n) {
  const w = (i + 1) / Math.max(n, 1);
  return 1 / (w * w + 0.1);
}

function decodeBit(theta, g) {
  const raw = (theta - g * (PI / 8)) / (PI / 2);
  const rounded = Math.round(raw);
  return Math.max(0, Math.min(1, rounded));
}

export function encodeBits(bitsInput, mode = "qlink", g = QLINK_GF) {
  const bits = String(bitsInput || "")
    .replace(/[^01]/g, "")
    .split("")
    .map(Number);
  const n = bits.length || 1;
  const useQsam = mode === "qsam";
  const gFactors = bits.map((_, i) => (useQsam ? qsamG(i, n) : Number(g) || QLINK_GF));
  const thetas = bits.map((bit, i) => bit * (PI / 2) + gFactors[i] * (PI / 8));
  const decoded = thetas.map((theta, i) => decodeBit(theta, gFactors[i]));
  const roundtrip_ok = decoded.join("") === bits.join("");
  const p1 = thetas.map((theta) => Math.sin(theta / 2) ** 2);
  return {
    mode: useQsam ? "qsam" : "qlink",
    bits: bits.join(""),
    g: useQsam ? gFactors : gFactors[0] ?? QLINK_GF,
    g_factors: gFactors,
    thetas,
    p1,
    decoded: decoded.join(""),
    roundtrip_ok,
    note: "NOT A LIVE IBM JOB",
  };
}

export function detectBitEncodeRequest(prompt) {
  const text = String(prompt || "");
  if (!/\b(encode|encoding| encoded)\b/i.test(text) && !/\b(qlink|q-?link|qsam|q-?token)\b/i.test(text)) {
    return null;
  }
  const bitMatch = text.match(/\b([01]{2,64})\b/);
  if (!bitMatch) return null;
  const asksEncode = /\b(encode|encoding|encoded|bit[- ]?string|bits)\b/i.test(text);
  const namesCodec = /\b(qlink|q-?link|qsam|q-?token|codex)\b/i.test(text);
  if (!asksEncode && !namesCodec) return null;
  if (!asksEncode && !/\b(qlink|q-?link|qsam|q-?token)\b/i.test(text)) return null;
  const mode = /\bqsam\b/i.test(text) && !/\b(qlink|q-?link)\b/i.test(text) ? "qsam" : "qlink";
  return { bits: bitMatch[1], mode, packet: encodeBits(bitMatch[1], mode) };
}

function fmt(n) {
  return Number(n).toFixed(8);
}

export function formatEncodeBlock(packet) {
  if (!packet?.bits) return "";
  const lines = [
    "",
    "",
    "[Verified bit encoding — use these exact values. Do not recompute or invent angles.]",
    `Mode: ${packet.mode === "qsam" ? "QSAM" : "QLink"}`,
    `Bits: ${packet.bits}`,
    packet.mode === "qsam"
      ? `g_i: ${packet.g_factors.map((g) => fmt(g)).join(", ")}`
      : `g: ${fmt(packet.g)}`,
    `theta_i: ${packet.thetas.map((t) => fmt(t)).join(", ")}`,
    `P(|1>): ${packet.p1.map((p) => fmt(p)).join(", ")}`,
    `Decode roundtrip: ${packet.decoded} (${packet.roundtrip_ok ? "ok" : "FAILED"})`,
    packet.note,
  ];
  return lines.join("\n");
}

export function formatEncodeReply(packet) {
  const title = packet.mode === "qsam" ? "QSAM" : "QLink";
  const rows = packet.bits.split("").map((bit, i) => {
    const g = packet.g_factors[i];
    return `| ${i} | ${bit} | ${fmt(g)} | ${fmt(packet.thetas[i])} | ${fmt(packet.p1[i])} | ${packet.decoded[i]} |`;
  });
  return [
    `${title} encoding of bits \`${packet.bits}\` uses θᵢ = bitᵢ · π/2 + g · π/8.`,
    packet.mode === "qsam"
      ? "QSAM uses position-dependent gᵢ = 1/(wᵢ² + 0.1) with wᵢ = (i+1)/n."
      : `Default QLink g = ${QLINK_GF}.`,
    "",
    "| i | bit | g | theta | P(|1>) | decoded |",
    "|---|-----|---|-------|--------|---------|",
    ...rows,
    "",
    `Decode roundtrip: \`${packet.decoded}\` (${packet.roundtrip_ok ? "matches the input bits" : "failed"}).`,
    packet.note + ".",
  ].join("\n");
}

export function encodePromptContext(prompt) {
  const hit = detectBitEncodeRequest(prompt);
  if (!hit) return { triggered: false, block: "", reply: "", packet: null };
  return {
    triggered: true,
    block: formatEncodeBlock(hit.packet),
    reply: formatEncodeReply(hit.packet),
    packet: hit.packet,
    exclusive: /^\s*encode\b/i.test(String(prompt || "")) || /\bencode the bits\b/i.test(String(prompt || "")),
  };
}
