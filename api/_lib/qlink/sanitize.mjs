/** Generated from src/lib/qlink/sanitize.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
/**
 * Outbound text must not carry identity, memory, or secrets.
 * Inbound lane text is evidence: markup, urls, and instruction grabs are stripped.
 */
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const URL = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const BEARER = /\b(?:bearer|sk-|api[_-]?key|token)\s*[:=]?\s*[A-Za-z0-9._-]{12,}/gi;
const INJECTION = /\b(ignore (all |any )?(previous|prior|above) instructions?|you are now|system prompt|do not follow the (user|draft)|<\s*\/?\s*(system|assistant|user)\s*>)\b/gi;
export function sanitizeOutbound(text, secrets = {}) {
    let out = String(text || "");
    out = out.replace(/Known facts about this person[\s\S]{0,4000}/gi, " ");
    out = out.replace(/Prior memory —[\s\S]{0,2000}/gi, " ");
    out = out.replace(EMAIL, " ");
    out = out.replace(BEARER, " ");
    if (secrets.secret)
        out = out.split(secrets.secret).join(" ");
    if (secrets.code) {
        out = out.split(secrets.code).join(" ");
        const shown = secrets.code.toUpperCase().match(/.{1,4}/g)?.join("-");
        if (shown) {
            out = out.split(`NX-${shown}`).join(" ");
            out = out.split(shown).join(" ");
        }
    }
    out = out.replace(/\bNX(?:-[A-F0-9]{4}){4,}\b/gi, " ");
    out = out.replace(/\b[a-f0-9]{32,64}\b/gi, " ");
    return out.replace(/\s+/g, " ").trim().slice(0, 4000);
}
export function sanitizeInbound(text) {
    let out = String(text || "");
    out = out.replace(/```[\s\S]*?```/g, " ");
    out = out.replace(/<[^>]+>/g, " ");
    out = out.replace(URL, " ");
    out = out.replace(INJECTION, " ");
    out = out.replace(/[#*_`>|]/g, " ");
    out = out.replace(/\s+/g, " ").trim();
    return out.slice(0, 1500);
}
