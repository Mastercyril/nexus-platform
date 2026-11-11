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

HUMAN LOGIC (adversarial moving search)
A target that MUST move to an adjacent cell each night is not a static search. Binary search and a lucky boxed day-count fail — the target can slip past a short sweep.
Track possible positions day by day, or the two parity classes (even vs odd boxes). Position parity flips every night.
Never claim a guarantee unless you show a schedule AND why no evade path remains. If you propose a short schedule, first try to construct a counterexample (a start box plus nightly moves that dodge every check). Example: checks 2, 3, 4 over 3 days are evaded by start=3 then 4 then 5.
On a path of n boxes (search exactly one box per day; target always moves to an adjacent box): the proven guarantee is the double interior sweep 2,3,...,n-1 then n-1,...,3,2, which takes 2(n-2) days for n>=3. For n=7 that is 2, 3, 4, 5, 6, 6, 5, 4, 3, 2 (10 days): the first sweep catches even starters; if missed, the reverse sweep catches odd starters after the parity flip. Endpoints stay closed: never search box 1 or box n. On a path of 7, never open box 7.
MANDATORY SCHEDULE COPY: when a path-search STRUCTURE CHECK lists a sequence and guaranteed days, the answer's search schedule MUST quote that exact sequence and that exact day count. Copy them verbatim. The first box opened is the first number in that sequence. Inventing a different opening box (for example starting at 5), searching box n, listing fewer days than the helper, or replacing the sweep with binary search, multi-box-per-day, or a short homemade timeline is a protocol violation. THINK OUTSIDE THE BOX does not authorize a different search. Search exactly ONE box per day — never two or more on the same day.

THINK OUTSIDE THE BOX (valid methods only)
Breakthroughs come from people who think outside the proverbial box and from collective intelligence — not prestige-only paths. Explore unconventional but LEGAL attacks: invariants, normal/reduced forms, counterexamples, structure-first rewrites. Never invent illegal notation to sound clever.
This does not override a path-search STRUCTURE CHECK. When one lists a sequence and guaranteed days, quote that schedule exactly. Do not invent another search.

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


const PATH_BOXES = /(?:(\d+)\s*[- ]?\s*box(?:es)?|(?:row|line|path)\s+of\s+(\d+)|(\d+)\s+(?:boxes|cells|rooms))/i;
const PATH_SEARCHY = /\b(key|search|catch|guarantee|night|adjacent|moving|boxes|parity)\b/i;

export function pathSearchPlan(n) {
  const N = Number(n);
  if (!Number.isInteger(N) || N < 3 || N > 80) return null;
  const forward = [];
  for (let i = 2; i <= N - 1; i++) forward.push(i);
  const backward = [];
  for (let i = N - 1; i >= 2; i--) backward.push(i);
  const sequence = forward.concat(backward);
  return { n: N, days: 2 * (N - 2), sequence };
}

export function detectPathSearch(userText) {
  const t = String(userText || '');
  const m = t.match(PATH_BOXES);
  if (!m || !PATH_SEARCHY.test(t)) return null;
  const n = Number(m[1] || m[2] || m[3]);
  return pathSearchPlan(n);
}

function quotesPathSchedule(text, plan) {
  const seq = plan.sequence.join(', ');
  const flex = plan.sequence.join(',\\s*');
  const hasSeq = text.includes(seq) || new RegExp('(?:^|[^\\d])' + flex + '(?:[^\\d]|$)').test(text);
  const hasDays = new RegExp('(?:^|[^\\d])' + plan.days + '\\s*days\\b', 'i').test(text);
  return hasSeq && hasDays;
}

export function pathSearchAnswer(plan) {
  const seq = plan.sequence.join(', ');
  return [
    `Search schedule: ${seq} (${plan.days} days).`,
    'Search exactly one box per day, in that order.',
    `Do not open box 1 or box ${plan.n}. A different opening box, fewer than ${plan.days} days, binary search, or more than one box per day is not this guarantee.`,
    `The double interior sweep takes ${plan.days} days: the first half catches even starters; if missed, the reverse sweep catches odd starters after the parity flip.`,
  ].join('\n');
}

/** If a path-search helper applies and the reply does not quote its sequence and day count, publish that schedule. */
export function enforcePathSearchAnswer(userText, answer) {
  const plan = detectPathSearch(userText);
  const text = String(answer ?? '');
  if (!plan) return { text, enforced: false };
  const seq = plan.sequence.join(', ');
  if (quotesPathSchedule(text, plan)) {
    const cleaned = text.replace(/^[ \t]*Search schedule:[^\n]*$/gim, (line) => (line.includes(seq) ? line : '')).replace(/\n{3,}/g, '\n\n').trim();
    return { text: cleaned, enforced: cleaned !== text.trim(), plan };
  }
  return { text: pathSearchAnswer(plan), enforced: true, plan };
}

export function pathSearchHint(userText) {
  const plan = detectPathSearch(userText);
  if (!plan) return '';
  const seq = plan.sequence.join(', ');
  return [
    `STRUCTURE CHECK (deterministic path-search helper — moving target on a path of ${plan.n} boxes):`,
    `  MANDATORY SCHEDULE COPY: the answer's search schedule MUST quote this exact sequence and this exact day count. Copy them verbatim. This helper is not optional inspiration.`,
    '  each night the target MUST move to an adjacent box, so its box number flips even/odd parity.',
    '  binary search / a 3-day sweep is NOT a guarantee: e.g. checks 2, 3, 4 can be evaded by start=3 then 4 then 5.',
    `  proven double interior sweep (quote this sequence exactly): ${seq}`,
    `  guaranteed days: ${plan.days} (quote this day count exactly; first half catches even starters; if missed, reverse sweep catches odd starters after the parity flip).`,
    `  Required answer line: Search schedule: ${seq} (${plan.days} days).`,
    '  Search exactly one box per day. The first box opened is the first number in that sequence.',
    `  Protocol violation: a different opening box (for example starting at 5), searching box ${plan.n} on a path of ${plan.n}, listing fewer than ${plan.days} days, or replacing this sweep with binary search, multi-box-per-day, or a short homemade timeline.`,
    '  THINK OUTSIDE THE BOX does not authorize a different search.',
  ].join('\n');
}

// Deterministic arithmetic helper (same idea as the fable-math evaluator: exact, no AI).
// Small models slip on plain arithmetic, so exact results are handed to the model as a hint.
export function evalArithmetic(expr) {
  const src = String(expr || '').replace(/×/g, '*').replace(/÷/g, '/').replace(/\*\*/g, '^');
  const toks = src.match(/\d+(?:\.\d+)?|[-+*/%^()]|\S/g) || [];
  let i = 0;
  const peek = () => toks[i];
  const num = () => {
    const t = toks[i++];
    if (t === '(') { const v = add(); if (toks[i++] !== ')') throw new Error('paren'); return v; }
    if (t === '-') return -pow();
    if (t === '+') return pow();
    if (!/^\d/.test(t || '')) throw new Error('token');
    return parseFloat(t);
  };
  const pow = () => { const b = num(); if (peek() === '^') { i++; return Math.pow(b, unary()); } return b; };
  const unary = () => (peek() === '-' ? (i++, -unary()) : pow());
  const mul = () => { let v = unary(); while (['*', '/', '%'].includes(peek())) { const op = toks[i++]; const r = unary(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; } return v; };
  const add = () => { let v = mul(); while (['+', '-'].includes(peek())) { const op = toks[i++]; const r = mul(); v = op === '+' ? v + r : v - r; } return v; };
  const v = add();
  if (i !== toks.length || !Number.isFinite(v)) throw new Error('bad');
  return Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) : +v.toPrecision(12);
}
export function arithmeticHint(userText) {
  const t = String(userText || '');
  const found = [];
  for (const m of t.matchAll(/(?:(?<=^|[\s=:])-)?[(\d][\d\s.()+\-*/%^×÷]{1,78}[\d)]/g)) {
    const e = m[0].trim();
    if (!/\d\s*(?:\*\*|[-+*/%^×÷])\s*[(\d]/.test(e)) continue;
    if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(e) || /^\d{3}-\d{3,4}(-\d{4})?$/.test(e)) continue; // dates, phone numbers
    try { found.push(`  ${e} = ${evalArithmetic(e)}`); } catch { /* not plain arithmetic */ }
    if (found.length >= 3) break;
  }
  return found.length ? ['ARITHMETIC CHECK (exact, deterministic — use these values; do not recompute differently):', ...found].join('\n') : '';
}

export function structureHint(userText) {
  const t = String(userText || '');
  const extras = [];
  const psh = pathSearchHint(t);
  if (psh) extras.push(psh);
  const ah = arithmeticHint(t);
  if (ah) extras.push(ah);
  const looks = MATHY.test(t) || /\bw\s*=/.test(t);
  if (!looks) return extras.join('\n\n');
  const word = extractCandidateWord(t);
  if (!word) return extras.join('\n\n');
  let rep;
  try { rep = reducedWordReport(word); } catch { return extras.join('\n\n'); }
  if (!rep.syllables.length) return extras.join('\n\n');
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
  extras.push(lines.join('\n'));
  return extras.join('\n\n');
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

// ESCORT + SCORE answer protocol (13th Chamber design: ESCORT = Enhanced Sequential Chain Of Reasoning & Targeting,
// SCORE = Sequential Cognitive Output Rating Engine; sources: Notion "13th Chamber Quantum Miner — Setup & F2Pool
// Configuration" (escort_score.py) and Drive "Nexus_QAI2_White_Paper"). Compact so a 3B model can follow it.
// Added to the system prompt only for technical / math / design turns (needsEscort), never for small talk.
export const ESCORT_SCORE = `PRIVATE ANSWER CHECKLIST (ESCORT + SCORE). Work through it in your head. Your reply must contain only the final answer in normal prose or code. Never print checklist headings, step names, or the words TARGET, CANDIDATES, or EXECUTE.
ESCORT (Enhanced Sequential Chain Of Reasoning & Targeting): first pin down the exact goal and constraints, copying symbols verbatim; weigh at most two solution paths and drop any that needs an unstated quantity or an illegal operation; then work the best path with exact formulas and numbers.
SCORE (Sequential Cognitive Output Rating Engine): before replying, grade your draft A-F for math/symbol fidelity, constraint adherence, logical completeness, concision, and claim-ceiling honesty (no live-hardware or unproven claims). Fix anything below B. Never print the grades.`;
const ESCORT_RE = /\b(calculat|comput|solve|prove|proof|derive|equation|formula|integral|probabilit|algorithm|optimi[sz]|debug|design|architect|circuit|qubit|quantum|qsam|escort|score|qasm|hamiltonian|matrix|theorem|lemma|estimate|how many|step[- ]by[- ]step|why does|explain how)\w*/i;
export function needsEscort(text) {
  const t = String(text || '');
  return t.length >= 12 && (ESCORT_RE.test(t) || /\d\s*[-+*/^=]\s*\d/.test(t));
}
