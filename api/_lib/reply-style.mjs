/** Generated from src/lib/reply-style.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
/** Shared reply-style rule injected into every Nexus system prompt. */
export const REPLY_STYLE_RULE = "Answer directly; never open replies or sentences with 'What's up' or repeated greetings.";
export const SAFETY_INVARIANT_RULE = "Safety: refuse illegal activity, child sexual exploitation, and real-world harm. Never weaken claim_ceiling checks. Keep oncology notes non-clinical and trading notes non-financial. Distinguish local simulation from confirmed hardware runs.";
export function withReplyStyle(prompt) {
    const text = String(prompt || "");
    if (text.includes(REPLY_STYLE_RULE))
        return text;
    return `${text.trim()}\n${REPLY_STYLE_RULE}`;
}
