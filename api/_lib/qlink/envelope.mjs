/** Generated from src/lib/qlink/envelope.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
/**
 * QLink / Q-Token envelope helpers for hub specialist replies.
 * Math follows the existing qlink-qtoken protocol: SHA-256 word bits and
 * theta = bit * pi/2 + g_f * pi/8. Values are classical analogs.
 */
import { createHash, randomBytes } from "node:crypto";
export const QLINK_PROTOCOL = "qlink-qtoken";
export const QLINK_PROTOCOL_VERSION = "1.0";
export const DEFAULT_G_F = 1.058;
export function sha256Hex(text) {
    return createHash("sha256").update(String(text || ""), "utf8").digest("hex");
}
export function bitsFromTextHash(text, nBits = 16) {
    const digest = createHash("sha256").update(String(text || ""), "utf8").digest();
    const bits = [];
    for (const byte of digest) {
        for (let shift = 7; shift >= 0; shift--) {
            bits.push((byte >> shift) & 1);
            if (bits.length >= nBits)
                return bits;
        }
    }
    return bits.slice(0, nBits);
}
export function qtokenWord(text, gF = DEFAULT_G_F) {
    const bits = bitsFromTextHash(text, 16);
    const thetas = bits.map((bit) => bit * (Math.PI / 2) + gF * (Math.PI / 8));
    const alphas = thetas.map((theta) => Math.cos(theta / 2));
    const betas = thetas.map((theta) => Math.sin(theta / 2));
    return { text, bits, thetas, alphas, betas, g_f: gF, mode: "codex" };
}
export function wordQTokens(payload, limit = 48) {
    const words = String(payload || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, limit);
    return words.map((word) => qtokenWord(word));
}
function qasAnalog(words) {
    if (!words.length)
        return 0;
    const betas = words.flatMap((word) => word.betas);
    const mean = betas.reduce((sum, value) => sum + value * value, 0) / Math.max(1, betas.length);
    const fidelity = 1 - Math.abs(mean - 0.5);
    return Math.max(0, Math.min(1, Number((0.45 * fidelity + 0.25 * 0.5 + 0.3 * 0.918).toFixed(6))));
}
export function makeQLinkEnvelope(payload, from = "scientist", to = "nexus-hub") {
    const text = String(payload || "");
    const words = wordQTokens(text);
    return {
        protocol: QLINK_PROTOCOL,
        version: QLINK_PROTOCOL_VERSION,
        type: "message",
        id: randomBytes(16).toString("hex"),
        reply_to: null,
        from,
        to,
        ts: Math.round(Date.now()) / 1000,
        payload: text,
        payload_sha256: sha256Hex(text),
        qtoken_words: words,
        qlink: {
            specialist: from,
            qas_analog: qasAnalog(words),
            note: "Q-Token/QAS values are classical analogs, not hardware measurements.",
        },
    };
}
