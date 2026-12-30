export type QuditResult = {
  d: number;
  registers: number;
  qubits: number;
  unused: number;
  qasm: string;
  instructionCount: number;
  outcomes: { level: number[]; bits: string; probability: number; amplitude: number[] }[];
  observed?: { shots: number; leaked: number; leakage: number };
};
export function runQudit(input: unknown): QuditResult;
