export type Policy = Record<
  string,
  { weight: number; baseline: number; count: number; checkpoint?: number }
>;
export type Grade = {
  gel: number;
  eligible: boolean;
  kind: string;
  dimensions: Record<string, number>;
};
type Row = {
  id: string;
  ts: number;
  stability?: number;
  lastRecall?: number;
  recalls?: number;
  body?: string;
  summary?: string;
};
export function escort(
  prompt: string,
  policy?: Policy,
): { strategy: string; matched: string[]; hint: string };
export function grade(prompt: string, text: string, auditOK?: boolean): Grade;
export function evolve(
  policy: Policy | undefined,
  key: string,
  sample: Grade,
  checksPassed?: boolean,
): { policy: Policy; action: string };
export function reinforce<T extends Row>(row: T, now: number): T;
export function selectMemories(
  rows: Row[],
  query: string,
  now?: number,
): { picked: string[]; ids: string[]; dreams: string[][] };
export function looksLikeSecret(text: string): boolean;
