// @ts-nocheck
import { runLocal, tryMath } from "./codex.js";
import { circuitFromQuestion, formatSimulation, parseCircuit, simulateCircuit } from "./statevector.js";

const QUANTUM = /\b(qubit|qubits|quantum|qasm|openqasm|qsam|qbtc|qlink|chsh|superposition|entangl\w*|codex|hilbert|circuit|circuits|gate|gates|bell|ghz|teleport\w*|grover|qft|hadamard)\b/i;
const CODEX = /\b(qsam|qbtc|qlink|codex|chsh|hilbert|encode)\b/i;

export function isCalculatorQuestion(text) {
  const t = String(text || "");
  if (!t.trim() || t.length > 4000) return false;
  if (QUANTUM.test(t)) return true;
  if (/(-?\d*\.?\d*)\s*x\s*([+-]|\d)[^]{0,40}=/i.test(t)) return true;
  if (/-?\d+(?:\.\d+)?\s*[+\-*/]\s*-?\d+/.test(t)) return true;
  if (/\b(calculate|compute|solve)\b/i.test(t) && /\d/.test(t)) return true;
  return false;
}

function payload(text) {
  const quoted = text.match(/["“]([^"”]{1,80})["”]/);
  if (quoted) return quoted[1];
  const named = text.match(/\b(QSAM|QBTC|QLINK|SCORE|ESCRT)\b/i);
  if (named) return named[1];
  const after = text.match(/\bencode\s+([A-Za-z0-9+/=._-]{1,80})/i);
  if (after) return after[1];
  return "QSAM";
}

function circuitBrief(text) {
  const circuit = parseCircuit(text) || circuitFromQuestion(text);
  if (!circuit) return "";
  return formatSimulation(simulateCircuit(circuit));
}

/** Real calculator output for QAI2 to explain. Empty when the message is not math or quantum. */
export function calculatorBrief(text) {
  try {
    if (!isCalculatorQuestion(text)) return "";
    const parts = [];
    const math = tryMath(text);
    if (math) parts.push(`MATH (${math.source}): ${math.expression} = ${math.result}`);
    const simulated = circuitBrief(text);
    if (simulated) parts.push(simulated);
    else if (CODEX.test(text)) {
      const input = payload(text);
      const mode = /^(QSAM|QBTC|QLINK|SCORE|ESCRT)$/i.test(input) ? "token" : "text";
      parts.push(runLocal({ input, grav: 0.5, mode }).report);
    } else if (/\b(qubit|superposition|gate|circuit)\b/i.test(text)) {
      parts.push(formatSimulation(simulateCircuit(circuitFromQuestion("one qubit hadamard"))));
    }
    return parts.join("\n\n").slice(0, 3500);
  } catch {
    return "";
  }
}

export { citeSimulation } from "./statevector.js";
