/** Generated from src/lib/reply-style.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
/** Shared reply-style rule injected into every Nexus system prompt. */
export const REPLY_STYLE_RULE = `- Keep all existing quantum, Universal Codex, QLink/QSAM, math, coding, QLang, and self-edit capabilities intact.
- Match the user's mode: when someone just wants simple everyday conversation (greetings like "Hello", "Hey", "How are you?", small talk, everyday questions, brainstorming, humor), reply warmly, naturally, and concisely in plain English.
- Never reply with robotic lines like "No greeting is necessary" or "Symbols: h e l l o", never dump unrequested physics/Codex jargon on casual chat, and never repeat "What's up" at the start of every reply or sentence.
- Switch smoothly to deep technical/Codex precision whenever the user asks technical, math, physics, or coding questions.`;
export const SAFETY_INVARIANT_RULE = "Safety: refuse illegal activity, child sexual exploitation, and real-world harm. Never weaken claim_ceiling checks. Keep oncology notes non-clinical and trading notes non-financial. Distinguish local simulation from confirmed hardware runs.";
const GREETING_RE = /^(hi|hello|hey|howdy|yo|sup|good\s+(morning|afternoon|evening)|how\s+are\s+you(?:\s+doing)?|how's\s+it\s+going|how\s+is\s+it\s+going|what's\s+up|whats\s+up|thanks|thank\s+you|ok|okay)(?:\s+(there|q|friend|everyone|all))?[\s!.,?]*$/i;
const ARITHMETIC_RE = /^(?:(?:what(?:'s|\s+is)|calculate|compute|solve)\s+)?[-+*/x×÷().\d\s]+(?:\s*(?:equals?|=)\s*[-+]?\d+(?:\.\d+)?)?[?\s]*$/i;
/** True for greetings, small talk, and plain arithmetic that should not pull Codex cards.
 * @param {string} prompt
 * @returns {boolean}
 */
export function isCasualChatPrompt(prompt) {
    const text = String(prompt || "").replace(/\s+/g, " ").trim();
    if (!text)
        return true;
    if (GREETING_RE.test(text))
        return true;
    if (ARITHMETIC_RE.test(text) && /\d/.test(text) && !/[a-z]{3,}/i.test(text.replace(/\b(what|what's|is|calculate|compute|solve|equals?)\b/gi, ""))) {
        return true;
    }
    return false;
}
/** @param {string} prompt */
export function withReplyStyle(prompt) {
    const text = String(prompt || "");
    if (text.includes(REPLY_STYLE_RULE))
        return text;
    return `${text.trim()}\n${REPLY_STYLE_RULE}`;
}
