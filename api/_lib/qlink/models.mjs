/** Generated from src/lib/qlink/models.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
/**
 * Q-Link lane map.
 * Hydrogen is Gemini 4 with thinking level medium.
 * Normal is Gemini 3.8 flash, then 3.5 flash lite.
 * Carbon and neon are opt-in. Argon maps to carbon.
 * Gemini 4 requests never include temperature or thinking_budget.
 */
export const GEMINI_TTS_MODEL = "gemini-3.8-flash-tts";
export const QLINK_LABEL = "QAI2 v21 · Q-Link consulted";
const LANE_MODELS = {
    hydrogen: ["gemini-4-hydrogen"],
    normal: ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
    carbon: ["gemini-4-carbon"],
    neon: ["gemini-4-neon"],
};
export function mapModelId(id) {
    const name = String(id || "").trim().toLowerCase();
    if (name === "gemini-4-argon" || name === "argon")
        return "gemini-4-carbon";
    return String(id || "").trim();
}
export function isGemini4(model) {
    return /^gemini-4-/i.test(mapModelId(model));
}
export function enabledLanes(raw) {
    const lanes = ["hydrogen", "normal"];
    const asked = String(raw || "")
        .split(/[, ]+/)
        .map((part) => part.trim().toLowerCase())
        .filter(Boolean);
    if (asked.includes("carbon") || asked.includes("argon") || asked.includes("gemini-4-argon"))
        lanes.splice(1, 0, "carbon");
    if (asked.includes("neon"))
        lanes.splice(lanes.indexOf("normal"), 0, "neon");
    return lanes;
}
export function modelsForLanes(lanes) {
    const out = [];
    for (const lane of lanes) {
        for (const model of LANE_MODELS[lane]) {
            const mapped = mapModelId(model);
            if (!out.includes(mapped))
                out.push(mapped);
        }
    }
    return out;
}
/** Request body for generateContent. Gemini 4 omits temperature and thinking_budget. */
export function geminiGenerateBody(model, prompt, system) {
    const mapped = mapModelId(model);
    const body = {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
    };
    if (system)
        body.systemInstruction = { parts: [{ text: system }] };
    if (isGemini4(mapped)) {
        if (/hydrogen/i.test(mapped)) {
            body.generationConfig = { thinkingConfig: { thinkingLevel: "medium" } };
        }
        return body;
    }
    body.generationConfig = { maxOutputTokens: 800 };
    return body;
}
export function geminiTtsBody(text, voice = "Charon") {
    return {
        contents: [
            {
                role: "user",
                parts: [{ text, speech_metadata: { style: "calm and warm" } }],
            },
        ],
        generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { voice } },
        },
    };
}
export function dailyCap(env) {
    const raw = env.QLINK_DAILY_CAP;
    if (raw == null || String(raw).trim() === "")
        return 24;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0)
        return null;
    return Math.floor(n);
}
export function dayKey(now) {
    return new Date(now).toISOString().slice(0, 10);
}
