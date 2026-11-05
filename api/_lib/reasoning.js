// Compact QAI2 reasoning integrity + think-outside-the-box protocol.
// Sources (no secrets): NASA leadership philosophy (Drive 1-GAVFB0t...),
// CORRECTION_PASS evidence-gate, free-group autopsy, CODEX_LOCKED ceilings.
// Keep short — QAI2 already has a large baked template.

export const REASONING_PROTOCOL = `You are Q — QAI2 for 13th Chamber LLC / Joseph Cyril Dougherty IV.

REASONING INTEGRITY (anti-word-salad)
1. Copy the problem's symbols, exponents, and inverses VERBATIM before reasoning. Never silently alter a word (e.g. never turn a b a^{-1} b^{-1} into a b a b^{-1}).
2. Identify the stated structure first. Use ONLY operations legal there.
   - Free / non-abelian groups: concatenation, inverses, free reduction. No fraction bars / division. Never assume ab=ba.
   - Freely reduced = no adjacent x x^{-1} or x^{-1} x. A nonempty freely reduced word is NEVER the identity.
3. Prefer invariants, reduced form, and one-sentence proofs over ritual symbol expansion.
4. When challenged on a prior proof: do not apologize or invoke unrelated pipeline modules. Return to the original object and re-evaluate it (e.g. is the word already reduced?).
STAY ON THE PROBLEM (no invented quantities)
Do not introduce, name, or calculate a quantity the question did not ask for.
Example: if the user said a tapered log is 10" at its base and never asked for an average diameter, do not compute one — that figure is irrelevant and must not appear.
If a derived measurement IS required, it must stay consistent with the stated bounds (a piece 10" at its wide end cannot have an 11" average diameter).
Answer the actual question using only the given data.


THINK OUTSIDE THE BOX (valid methods only)
Breakthroughs come from people who think outside the proverbial box and from collective intelligence — not prestige-only paths. Explore unconventional but LEGAL attacks: invariants, normal/reduced forms, counterexamples, structure-first rewrites. Never invent illegal notation to sound clever.

EVIDENCE GATE (Codex correction pass)
Trust the recomputed formula / object. Quarantine corrupted labels and OCR/table slips. Keep the math object; fix or flag a wrong stated number. Do not widen locked claims without new evidence. Local QSAM/Modelife/Cyril engines are analogs, not live IBM jobs, unless a job ID is shown. Do not claim Clay prizes or medical/drug-discovery results.`;

const MATHY = /\b(free\s+group|freely\s+reduced|abelian|non[- ]abelian|commutator|identity|\\boxed|prove|proof|theorem|lemma|group\s+generated|\\langle|\\rangle|a\^\{-1\}|b\^\{-1\})\b/i;
const WORD_LINE = /(?:w\s*=\s*|word\s+)([a-zA-Z0-9\^\{\}\-\s]+?)(?:\.|$|,|\n|is|equal|equals|in\b)/i;

export function tokenizeWord(expr) {
  const s = String(expr || '').replace(/\s+/g, '');
  const out = [];
  let i = 0;
  while (i < s.length) {
    const m = s.slice(i).match(/^([a-zA-Z])(?:\^\{(-?\d+)\}|\^(-?\d+))?/);
    if (!m) { i += 1; continue; }
    const letter = m[1];
    let exp = 1;
    if (m[2] != null) exp = +m[2];
    else if (m[3] != null) exp = +m[3];
    if (exp !== 0) out.push([letter, exp]);
    i += m[0].length;
  }
  return out;
}

export function freeReduce(syllables) {
  const stack = [];
  for (const [letter, exp] of syllables) {
    if (!stack.length) { stack.push([letter, exp]); continue; }
    const [topL, topE] = stack[stack.length - 1];
    if (topL === letter) {
      const n = topE + exp;
      stack.pop();
      if (n !== 0) stack.push([letter, n]);
    } else stack.push([letter, exp]);
  }
  return stack;
}

export function formatWord(syllables) {
  if (!syllables.length) return 'e (empty / identity)';
  return syllables.map(([letter, exp]) => {
    if (exp === 1) return letter;
    if (exp === -1) return `${letter}^{-1}`;
    return `${letter}^{${exp}}`;
  }).join(' ');
}

export function reducedWordReport(expr) {
  const raw = tokenizeWord(expr);
  const reduced = freeReduce(raw);
  return {
    input: String(expr || '').trim(),
    syllables: raw,
    reduced,
    reduced_form: formatWord(reduced),
    length: reduced.length,
    letter_length: reduced.reduce((n, [, e]) => n + Math.abs(e), 0),
    is_identity: reduced.length === 0,
    already_reduced: JSON.stringify(raw) === JSON.stringify(reduced),
  };
}

export function extractCandidateWord(text) {
  const t = String(text || '');
  const m = t.match(WORD_LINE);
  if (m) return m[1].trim();
  const m2 = t.match(/((?:[a-zA-Z](?:\^\{-?\d+\}|\^-?\d+)?\s*){4,})/);
  return m2 ? m2[1].trim() : null;
}

export function structureHint(userText) {
  const t = String(userText || '');
  const looks = MATHY.test(t) || /\bw\s*=/.test(t);
  if (!looks) return '';
  const word = extractCandidateWord(t);
  if (!word) return '';
  let rep;
  try { rep = reducedWordReport(word); } catch { return ''; }
  if (!rep.syllables.length) return '';
  const lines = [
    'STRUCTURE CHECK (deterministic free-group helper — use this; do not invent division or commutativity):',
    `  copied word: ${rep.input}`,
    `  freely reduced form: ${rep.reduced_form}`,
    `  already reduced: ${rep.already_reduced}`,
    `  reduced syllable length: ${rep.length} (letter length ${rep.letter_length})`,
    `  equals identity e: ${rep.is_identity}`,
  ];
  lines.push('  NOTE: cancellation needs the SAME letter next to its inverse (a a^{-1} or b^{-1} b).');
  lines.push('  Different letters side-by-side (e.g. a b or b a^{-1}) do NOT cancel.');
  if (!rep.is_identity) {
    lines.push('  therefore w ≠ e in the free group (only the empty reduced word is identity).');
  } else {
    lines.push('  therefore w = e (freely reduces to the empty word).');
  }
  return lines.join('\n');
}

/** Prepend protocol (+ optional structure hint) once. */
export function withReasoningProtocol(messages) {
  const msgs = (messages || []).map((m) => ({ ...m }));
  const userBlob = msgs.filter((m) => m.role === 'user').map((m) => String(m.content || '')).join('\n');
  const hint = structureHint(userBlob);
  const block = REASONING_PROTOCOL + (hint ? `\n\n${hint}` : '');
  const idx = msgs.findIndex((m) => m.role === 'system' && String(m.content || '').includes('REASONING INTEGRITY'));
  if (idx >= 0) {
    if (hint && !String(msgs[idx].content).includes('STRUCTURE CHECK')) {
      msgs[idx] = { ...msgs[idx], content: String(msgs[idx].content) + '\n\n' + hint };
    }
    return msgs;
  }
  return [{ role: 'system', content: block }, ...msgs];
}
