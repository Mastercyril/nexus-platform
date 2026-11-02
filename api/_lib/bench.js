// "QAI2 vs The World" benchmark (ported from the user's Colab notebook CELL 4 prompts + CELL 7 basic_score).
// Notebook scorer: baseline 5, error -> 0, <50 chars -> 1, + min(len/500, 2), prompt-specific bonuses, cap 10.
// The notebook's bonuses targeted older prompt ids; quantum-topic bonuses below are added in the same style.
export const BENCHMARK_PROMPTS = [
  { id: 'quantum_entanglement', label: 'Quantum Entanglement', prompt: 'Explain quantum entanglement in simple terms, discussing its implications for quantum computing and communication.' },
  { id: 'superposition_quantum_computing', label: 'Superposition & Quantum Computing', prompt: 'How does the principle of superposition enable quantum computers to solve problems that classical computers cannot? Provide a concrete example.' },
  { id: 'quantum_algorithms', label: 'Quantum Algorithms', prompt: "Describe Shor's algorithm and Grover's algorithm. For each, explain the problem it solves and why it is significant in quantum computing." },
  { id: 'quantum_mechanics_philosophy', label: 'Philosophy of QM', prompt: 'Discuss the philosophical interpretations of quantum mechanics, specifically contrasting the Copenhagen interpretation with the Many-Worlds interpretation.' },
  { id: 'qubit_implementation', label: 'Qubit Implementation', prompt: 'Explain different physical implementations of qubits (e.g., superconducting circuits, trapped ions, topological qubits), highlighting their advantages and disadvantages.' },
];
const BONUS = {
  quantum_entanglement: [[/correlat/, 0.5], [/measure/, 0.5], [/communicat|teleport|cryptograph|qkd/, 0.5]],
  superposition_quantum_computing: [[/superposition/, 0.5], [/example|e\.g\.|for instance/, 0.5], [/grover|shor|factor|search/, 0.5]],
  quantum_algorithms: [[/shor/, 0.5], [/grover/, 0.5], [/factor/, 0.5], [/sqrt|√|quadratic/, 0.5]],
  quantum_mechanics_philosophy: [[/copenhagen/, 0.5], [/many.worlds|everett/, 0.5], [/collapse|wave ?function/, 0.5]],
  qubit_implementation: [[/superconduct/, 0.5], [/trapped ion|ion trap/, 0.5], [/topolog/, 0.5], [/coherence|decoherence/, 0.5]],
  reasoning: [[/9/, 1.5], [/step|because/, 0.5]],
};
export function basicScore(response, promptId) {
  const resp = String(response || ''); const r = resp.toLowerCase();
  if (r.slice(0, 20).includes('error')) return 0;
  if (resp.length < 50) return 1;
  let s = 5 + Math.min(resp.length / 500, 2);
  for (const [re, b] of BONUS[promptId] || []) if (re.test(r)) s += b;
  return Math.min(Math.round(s * 10) / 10, 10);
}
