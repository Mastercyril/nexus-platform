export const REASONING_PROTOCOL = `REASONING INTEGRITY
1. Copy symbols, exponents, and inverses verbatim before reasoning. Never silently alter the problem.
2. Identify the stated structure and use only operations legal there.
   - In free and non-abelian groups, use concatenation, inverses, and free reduction; never assume commutativity or use division.
   - A freely reduced word has no adjacent pair of the form x x^-1 or x^-1 x. A nonempty freely reduced word is not the identity.
3. Prefer invariants, reduced forms, and concise proofs over ritual expansion.
4. When challenged on a proof, re-evaluate the original object rather than defending an unsupported step.

THINK OUTSIDE THE BOX
Explore unconventional but valid methods, such as invariants, normal forms, counterexamples, and structure-first rewrites. Do not invent illegal notation.

EVIDENCE GATE
Trust recomputed formulas and objects. Flag incorrect labels or numbers, and do not widen claims without evidence.`;

const MATHY =
  /\b(free\s+group|freely\s+reduced|abelian|non[- ]abelian|commutator|identity|prove|proof|theorem|lemma|group\s+generated)\b/i;
const WORD_LINE = /(?:\bw\s*=\s*|\bword\s+)(.+?)(?=\.|,|\bis\b|\bequals?\b|\bin\b|$)/i;
const TOKEN = /^([a-zA-Z])(?:\^\{(-?\d+)\}|\^(-?\d+))?/;

export function tokenizeWord(expr) {
  const input = String(expr ?? "").replace(/\s+/g, "");
  const syllables = [];
  let remaining = input;

  while (remaining) {
    const match = remaining.match(TOKEN);
    if (!match) return null;
    const exponent = Number(match[2] ?? match[3] ?? 1);
    if (exponent !== 0) syllables.push([match[1], exponent]);
    remaining = remaining.slice(match[0].length);
  }

  return syllables;
}

export function freeReduce(syllables) {
  const stack = [];
  for (const [letter, exponent] of syllables) {
    const top = stack.at(-1);
    if (top?.[0] === letter) {
      stack.pop();
      const combined = top[1] + exponent;
      if (combined !== 0) stack.push([letter, combined]);
    } else {
      stack.push([letter, exponent]);
    }
  }
  return stack;
}

function formatWord(syllables) {
  if (!syllables.length) return "e (empty / identity)";
  return syllables
    .map(([letter, exponent]) => (exponent === 1 ? letter : `${letter}^{${exponent}}`))
    .join(" ");
}

export function reducedWordReport(expression) {
  const input = String(expression ?? "").trim();
  const syllables = tokenizeWord(input);
  if (!syllables) return null;
  const reduced = freeReduce(syllables);

  return {
    input,
    syllables,
    reduced,
    reducedForm: formatWord(reduced),
    length: reduced.length,
    letterLength: reduced.reduce((length, [, exponent]) => length + Math.abs(exponent), 0),
    isIdentity: reduced.length === 0,
    alreadyReduced: JSON.stringify(syllables) === JSON.stringify(reduced),
  };
}

export function structureHint(userText) {
  const text = String(userText ?? "");
  if (!MATHY.test(text) && !/\bw\s*=/.test(text)) return "";
  const match = text.match(WORD_LINE);
  if (!match) return "";
  const report = reducedWordReport(match[1]);
  if (!report || !report.syllables.length) return "";

  const lines = [
    "STRUCTURE CHECK (deterministic free-group helper):",
    `  copied word: ${report.input}`,
    `  freely reduced form: ${report.reducedForm}`,
    `  already reduced: ${report.alreadyReduced}`,
    `  reduced syllable length: ${report.length} (letter length ${report.letterLength})`,
    `  equals identity e: ${report.isIdentity}`,
  ];
  if (!report.isIdentity) {
    lines.push(
      "  therefore w is not e in the free group (only the empty reduced word is identity).",
    );
  }
  return lines.join("\n");
}

export function withReasoningProtocol(messages) {
  const copiedMessages = (messages ?? []).map((message) => ({ ...message }));
  const userText = copiedMessages
    .filter((message) => message.role === "user")
    .map((message) => String(message.content ?? ""))
    .join("\n");
  const hint = structureHint(userText);
  const existingIndex = copiedMessages.findIndex(
    (message) =>
      message.role === "system" && String(message.content ?? "").includes("REASONING INTEGRITY"),
  );

  if (existingIndex >= 0) {
    if (hint && !String(copiedMessages[existingIndex].content).includes("STRUCTURE CHECK")) {
      copiedMessages[existingIndex] = {
        ...copiedMessages[existingIndex],
        content: `${copiedMessages[existingIndex].content}\n\n${hint}`,
      };
    }
    return copiedMessages;
  }

  return [
    { role: "system", content: `${REASONING_PROTOCOL}${hint ? `\n\n${hint}` : ""}` },
    ...copiedMessages,
  ];
}
