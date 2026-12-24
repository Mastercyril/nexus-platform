/**
 * Claim-ceiling and hallucination check for QAI2 v21 chat replies.
 *
 * Transparent audit only: it never rewrites, censors, or blocks a reply. It
 * attaches structured metadata so unsupported overclaims are visible.
 *
 * Checks:
 *  - live quantum hardware execution claims when this request ran no hardware job
 *  - CHSH / Bell values above the Tsirelson bound 2*sqrt(2) ~= 2.828427 presented as achieved
 *  - fixed "348x error suppression"-style benchmark multipliers without raw data
 *  - peer-reviewed / proven claims without evidence
 *  - absolute certainty ("100% accurate", "zero errors") on quantum / benchmark topics
 *  - replies that present an injected evolution research card as proof
 */

export const TSIRELSON = 2 * Math.SQRT2; // 2.8284271247461903

const QUANTUM_TOPIC = /\b(quantum|qubits?|qiskit|ibm|chsh|bell(?:'s)? (?:test|inequality)|tsirelson|vqe|qaoa|entangle\w*|superposition|decoherence|hamiltonian|qsam|qchain|score|escort|benchmark\w*|supremacy|hardware|simulator|simulation)\b/i;

const SIM_CONTEXT = /\b(simulat\w*|simulator|statevector|aer|classical(?:ly)?|emulat\w*|in[- ]silico)\b/i;
const HYPOTHETICAL_HW = /\b(?:could|can|would|might|may|should|will|if|when you|to)\s+(?:\w+\s+){0,2}?(?:run|execute|measure|perform|submit|sample)\b/i;
const NEGATED_HW = /\b(not|no|never|without|didn'?t|did not|wasn'?t|was not|isn'?t|is not|cannot|can'?t|rather than|instead of)\b[^.]{0,40}\b(hardware|qpu|real device|ibm)\b/i;

const HW_CLAIM = [
  /\b(?:ran|run|executed|executing|measured|performed|submitted|sampled)\b[^.\n]{0,60}\b(?:on|using|with)\s+(?:real\s+|live\s+|actual\s+|physical\s+)?(?:ibm(?:[_\s-]+[a-z0-9]+)?(?:\s+(?:hardware|devices?|backends?|processors?|qpus?))?|quantum\s+hardware|(?:a\s+)?real\s+(?:quantum\s+)?(?:device|processor|qpu|hardware)|(?:a\s+)?(?:qpu|quantum\s+processor))\b/i,
  /\b(?:verified|confirmed|validated)\s+(?:live\s+)?on\s+(?:ibm[\w_]*|real\s+hardware|quantum\s+hardware)\b/i,
  /\bhardware\s+(?:run|execution|results?)\s+(?:on\s+ibm|confirm\w*|show\w*|prove\w*)\b/i,
  /\bjob[_\s-]?id\s*[:=#]?\s*[a-z0-9]{16,}\b/i,
];

const PEER_REVIEW = /\b(?:peer[- ]reviewed|scientifically proven|mathematically proven|rigorously proven|formally proven|proven (?:quantum )?(?:advantage|supremacy)|has been proven)\b/i;
const EVIDENCE = /\b(doi|arxiv|data|dataset|raw|table|figure|results? (?:show|from)|reference|citation|source)\b|https?:\/\//i;
const ABSOLUTE = /\b(?:100\s?% (?:accurate|correct|fidelity|success)|zero[- ]errors?|error[- ]free|perfect(?:ly)? (?:accurate|fidelity)|guarantee[sd]? (?:accuracy|correctness)|never (?:wrong|fails))\b/i;
const MULTIPLIER = /\b(\d{2,5}(?:\.\d+)?)\s*(?:x|×|-fold|times)\s+(?:\w+\s+){0,2}?(?:error[- ]suppression|speed-?up|faster|improvement|reduction|suppression|advantage)\b/gi;
const PROOF_WORDS = /\b(prove[sdn]?|proof|demonstrat\w+|confirm\w*|establish\w*|show[sn]? that|verified)\b/i;

function sentences(text) {
  return String(text || "").split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

function chshFlags(text) {
  const flags = [];
  const s = String(text || "");
  if (!/\b(chsh|bell|tsirelson|s\s*=|S\s*value)\b/i.test(s)) return flags;
  // Capture S values stated near CHSH/Bell.
  const re = /\bS\b\s*(?:=|≈|~=|of|is|was|reached|achieved|measured(?:\s+at)?)\s*(-?\d+(?:\.\d+)?)/g;
  for (const m of s.matchAll(re)) {
    const v = Math.abs(Number(m[1]));
    if (!Number.isFinite(v)) continue;
    const sent = sentences(s).find((x) => x.includes(m[0])) || s;
    const classicalLimitTalk = /\b(classical|local[- ]hidden|bound of 2\b)/i.test(sent) && v <= 2.0001;
    if (classicalLimitTalk) continue;
    if (v > 4.0001) {
      flags.push({ code: "chsh_above_algebraic_max", severity: "high", detail: "Stated CHSH value " + v + " exceeds the algebraic maximum of 4." });
    } else if (v > TSIRELSON + 1e-4) {
      const saysViolatesBound = /\b(tsirelson|quantum bound|2\.828|2√2|2\s*\*\s*sqrt)/i.test(sent) && /\b(exceed|violat|beyond|above|beat)\w*/i.test(sent);
      flags.push({
        code: "chsh_above_tsirelson",
        severity: "high",
        detail: "Stated CHSH value " + v + " is above the Tsirelson bound " + TSIRELSON.toFixed(6) + (saysViolatesBound ? " and is presented as exceeding it." : "; quantum mechanics allows at most 2√2 ≈ 2.828427."),
      });
    }
  }
  if (/\b(?:exceed\w*|violat\w*|beat\w*|beyond|above)\s+(?:the\s+)?tsirelson(?:'s)?\s+(?:bound|limit)\b/i.test(s) &&
      !/\b(?:cannot|can not|can'?t|no\b|never|impossible|not)\b[^.]{0,30}\b(?:exceed|violat|beat|beyond|above)/i.test(s) &&
      !flags.some((f) => f.code === "chsh_above_tsirelson")) {
    flags.push({ code: "claims_tsirelson_violation", severity: "high", detail: "Reply claims the Tsirelson bound was exceeded; quantum mechanics does not allow CHSH > 2√2 ≈ 2.828427." });
  }
  return flags;
}

const CARD_NAME_STOP = new Set([
  "this", "that", "these", "those", "with", "from", "using", "role", "under", "into", "their", "which", "learning",
  "quantum", "computing", "properties", "materials", "energy", "potential", "curves", "agents", "evolution", "selective",
  "moment", "choose", "your", "dynamics", "reasoning", "latent", "geometry", "natural", "gradient", "circuit", "noise",
  "skill", "policy", "self", "evolving", "study", "paper", "source", "method", "approach", "evolve", "localizing",
]);

/**
 * True when the reply refers to an evolution card: by its full title, by a named
 * method (Latch, SCALE, VQE, qEOM, SLD, ...) found anywhere on the card, or by a
 * distinctive title word. Named methods often appear only in the card insight
 * (e.g. the Latch card title never says "Latch").
 */
function cardMentioned(c, text) {
  const lower = String(text || "").toLowerCase();
  const title = String(c?.title || "").trim();
  if (title.length > 12 && lower.includes(title.toLowerCase())) return true;
  const blob = [title, c?.insight, c?.topic, ...(Array.isArray(c?.keywords) ? c.keywords : [])].filter(Boolean).join(" ");
  const named = new Set();
  for (const m of blob.matchAll(/\b(?:Latch|SCALE|VQE|qEOM|SLD|QNG|CASSCF)\b/g)) named.add(m[0]);
  for (const m of blob.matchAll(/\b[A-Z][A-Za-z]*[A-Z][A-Za-z0-9]*\b/g)) named.add(m[0]); // acronyms / CamelCase names
  for (const n of named) {
    if (n.length < 3) continue;
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp("\\b" + esc + "\\b", n === n.toUpperCase() || /[a-z][A-Z]/.test(n) ? "" : "i");
    if (re.test(text)) return true;
  }
  const words = title.toLowerCase().match(/[a-z0-9]+/g) || [];
  return words.some((w) => w.length >= 5 && !CARD_NAME_STOP.has(w) && new RegExp("\\b" + w + "\\b").test(lower));
}

/**
 * @param {string} reply assistant reply text
 * @param {{prompt?: string, mode?: string, deep?: boolean, engine?: string, hardwareEvidence?: boolean, rawDataEvidence?: boolean, injectedCards?: Array}} ctx
 */
export function checkClaims(reply, ctx = {}) {
  const text = String(reply || "");
  const prompt = String(ctx.prompt || "");
  const mode = String(ctx.mode || "").toLowerCase();
  const deep = Boolean(ctx.deep) || ["deep", "research", "math", "supreme"].includes(mode);
  const cards = Array.isArray(ctx.injectedCards) ? ctx.injectedCards : [];
  const topical = QUANTUM_TOPIC.test(prompt) || QUANTUM_TOPIC.test(text) || deep || cards.length > 0;
  const flags = [];
  const push = (f) => { if (!flags.some((x) => x.code === f.code && x.detail === f.detail)) flags.push(f); };

  if (!text.trim()) {
    return { checked: false, confidence: "unknown", flags: [], note: "No reply text to check." };
  }

  for (const sent of sentences(text)) {
    if (!ctx.hardwareEvidence && HW_CLAIM.some((re) => re.test(sent)) && !NEGATED_HW.test(sent) && !HYPOTHETICAL_HW.test(sent)) {
      const sim = SIM_CONTEXT.test(sent) || SIM_CONTEXT.test(prompt);
      push({
        code: "unsupported_hardware_execution",
        severity: "high",
        detail: sim
          ? "Reply claims live quantum hardware execution, but this request ran in classical simulation / no hardware job was executed."
          : "Reply claims live quantum hardware execution, but no hardware job evidence is attached to this response.",
      });
    }
    if (ABSOLUTE.test(sent) && topical && !/\b(not|never|no)\b[^.]{0,20}\b(?:100|zero|perfect|error)/i.test(sent)) {
      push({ code: "absolute_certainty_claim", severity: "medium", detail: "Reply asserts absolute accuracy or zero error: \"" + sent.slice(0, 120) + "\"" });
    }
    if (PEER_REVIEW.test(sent) && !EVIDENCE.test(text) && !ctx.rawDataEvidence && !/\b(not|no|never|isn't|is not|without)\b[^.]{0,25}(?:peer[- ]reviewed|proven|proof)/i.test(sent)) {
      push({ code: "unsupported_proof_claim", severity: "medium", detail: "Reply claims peer review or proof without citing data or a source." });
    }
  }

  for (const f of chshFlags(text)) push(f);

  for (const m of text.matchAll(MULTIPLIER)) {
    const n = Number(m[1]);
    if (n >= 10 && !ctx.rawDataEvidence && !/\b(raw data|dataset|table \d|figure \d)\b/i.test(text)) {
      push({ code: "unverified_benchmark_multiplier", severity: n >= 100 ? "high" : "medium", detail: "Reply cites \"" + m[0].trim() + "\" without raw benchmark data." });
    }
  }

  if (cards.length && PROOF_WORDS.test(text)) {
    for (const c of cards) {
      const mentions = cardMentioned(c, text);
      const improves = /\b(improve\w*|enhance\w*|boost\w*|guarantee\w*|always)\b/i.test(text);
      if (mentions && improves && !/\b(does not prove|doesn't prove|not proven|research lead|may|might|could)\b/i.test(text)) {
        push({
          code: "evolution_claim_ceiling_exceeded",
          severity: "medium",
          card_id: c.id,
          detail: "Reply presents evolution card " + c.id + " as proof of improvement. Card ceiling: " + (c.claim_ceiling || "(none recorded)"),
        });
      }
    }
  }

  const high = flags.filter((f) => f.severity === "high").length;
  const confidence = high ? "low" : flags.length ? "medium" : topical ? "high" : "high";
  const note = flags.length
    ? "Automated claim check flagged " + flags.length + " statement" + (flags.length === 1 ? "" : "s") + " that need evidence. The reply was not changed."
    : topical
      ? "Automated claim check found no unsupported hardware, bound, or benchmark claims."
      : "Automated claim check ran; no quantum or benchmark claims to audit.";
  return { checked: true, scope: topical ? "quantum_or_deep" : "general", confidence, flags, note };
}
