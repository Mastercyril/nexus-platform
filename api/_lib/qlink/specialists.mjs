/** Generated from src/lib/qlink/specialists.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
/**
 * QLink specialist registry.
 * The scientist is the first live specialist the hub can consult.
 * Endpoint URLs stay in server config and never appear in public text.
 */
export const SCIENTIST_SPECIALIST = {
    id: "scientist",
    name: "Q — QLink Scientist",
    domain: "Universal Codex Pi / QLink / QSAM / quantum research",
};
export const QLINK_SPECIALISTS = [SCIENTIST_SPECIALIST];
export const DEFAULT_SCIENTIST_URL = "https://emprrac1--qai2-scientist-scientistserver-serve.us-east.modal.run";
export const DEFAULT_SCIENTIST_MODEL = "qai2-scientist";
export function scientistBaseUrl(env = {}) {
    const raw = String(env.QLINK_SCIENTIST_URL || DEFAULT_SCIENTIST_URL).trim();
    return raw.replace(/\/$/, "") || DEFAULT_SCIENTIST_URL;
}
export function scientistModel(env = {}) {
    const raw = String(env.QLINK_SCIENTIST_MODEL || DEFAULT_SCIENTIST_MODEL).trim();
    return raw || DEFAULT_SCIENTIST_MODEL;
}
export function specialistById(id) {
    return QLINK_SPECIALISTS.find((item) => item.id === id);
}
