/**
 * QLink specialist registry.
 * The scientist is the first live specialist the hub can consult.
 * Endpoint URLs stay in server config and never appear in public text.
 */

export type QLinkSpecialist = {
  id: string;
  name: string;
  domain: string;
};

export const SCIENTIST_SPECIALIST: QLinkSpecialist = {
  id: "scientist",
  name: "Q — QLink Scientist",
  domain: "Universal Codex Pi / QLink / QSAM / quantum research",
};

export const QLINK_SPECIALISTS: QLinkSpecialist[] = [SCIENTIST_SPECIALIST];

export const DEFAULT_SCIENTIST_URL =
  "https://emprrac1--qai2-scientist-scientistserver-serve.us-east.modal.run";

export const DEFAULT_SCIENTIST_MODEL = "qai2-scientist";

export function scientistBaseUrl(env: Record<string, string | undefined> = {}): string {
  const raw = String(env.QLINK_SCIENTIST_URL || DEFAULT_SCIENTIST_URL).trim();
  return raw.replace(/\/$/, "") || DEFAULT_SCIENTIST_URL;
}

export function scientistModel(env: Record<string, string | undefined> = {}): string {
  const raw = String(env.QLINK_SCIENTIST_MODEL || DEFAULT_SCIENTIST_MODEL).trim();
  return raw || DEFAULT_SCIENTIST_MODEL;
}

export function specialistById(id: string): QLinkSpecialist | undefined {
  return QLINK_SPECIALISTS.find((item) => item.id === id);
}
