/** Generated from src/lib/qlink/tts.server.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
/**
 * Gemini TTS for Q. Server key only. Missing key or cap returns skipped.
 */
import { geminiKeyFromEnv } from "../../../lib/gemini-models.js";
import { isSecret, isUnguessableCode } from "../nexus-identity.mjs";
import { loadRecord, saveRecord, blobStore } from "../private-store.mjs";
import { dailyCap, dayKey, GEMINI_TTS_MODEL, geminiTtsBody } from "./models.mjs";
if (typeof window !== "undefined")
    throw new Error("TTS is server-only");
function wavFromPcm(pcm, rate = 24000) {
    const header = Buffer.alloc(44);
    header.write("RIFF", 0);
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write("WAVE", 8);
    header.write("fmt ", 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write("data", 36);
    header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]);
}
export function audioBufferFromGemini(data) {
    const parts = data
        ?.candidates?.[0]?.content?.parts || [];
    for (const part of parts) {
        const inline = part.inlineData || part.inline_data;
        if (!inline?.data)
            continue;
        const buf = Buffer.from(inline.data, "base64");
        if (buf.length >= 12 && buf.subarray(0, 4).toString() === "RIFF")
            return buf;
        return wavFromPcm(buf);
    }
    return null;
}
export async function synthesizeQVoice(input) {
    const text = String(input.text || "").replace(/\s+/g, " ").trim().slice(0, 500);
    const env = input.env || process.env;
    const key = geminiKeyFromEnv(env);
    const cap = dailyCap(env);
    if (!text || !key || cap == null || !isUnguessableCode(input.code) || !isSecret(input.secret))
        return { skipped: true };
    const store = input.store || blobStore();
    const now = input.now ?? Date.now();
    let record;
    try {
        const loaded = await loadRecord(store, input.code, input.secret);
        record = loaded.record;
    }
    catch {
        return { skipped: true };
    }
    if (!record)
        return { skipped: true };
    const day = dayKey(now);
    const count = record.qlinkUsage?.day === day ? record.qlinkUsage.count : 0;
    if (count >= cap)
        return { skipped: true };
    record.qlinkUsage = { day, count: count + 1 };
    await saveRecord(store, input.code, record).catch(() => undefined);
    const fetchImpl = input.fetchImpl || fetch;
    const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent?key=${encodeURIComponent(key)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(geminiTtsBody(text, "Charon")),
        signal: AbortSignal.timeout(12000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
        return { skipped: true };
    const audio = audioBufferFromGemini(data);
    if (!audio)
        return { skipped: true };
    return { audioBase64: audio.toString("base64"), mime: "audio/wav" };
}
