// Portable, deterministic policy. No model calls, code generation or shared state.
const DAY = 86_400_000;
const SENSITIVE =
  /\b(?:password|passcode|seed phrase|private key|secret key|api key|token|ssn|social security|credit card|card number|cvv)\b|\b[a-f0-9]{40,}\b|\b\d{9,}\b/i;

export function shannonEntropy(str) {
  const s = String(str || "");
  if (!s.length) return 0;
  const freq = new Map();
  for (const ch of s) freq.set(ch, (freq.get(ch) || 0) + 1);
  let h = 0;
  for (const count of freq.values()) {
    const p = count / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

export function looksLikeSecret(text) {
  const s = String(text || "");
  if (SENSITIVE.test(s)) return true;
  for (const tok of s.split(/\s+/)) {
    const clean = tok.replace(/^[^a-zA-Z0-9_-]+|[^a-zA-Z0-9_-]+$/g, "");
    if (clean.length >= 24 && shannonEntropy(clean) >= 4.2) return true;
  }
  return false;
}
const rules = {
  comparative: [
    /\b(compare|versus|vs|difference|contrast)\b/i,
    "Compare on shared criteria and identify tradeoffs.",
  ],
  ethical: [
    /\b(ethical|ethics|fairness|consent|stakeholders)\b/i,
    "Identify stakeholders, harms and safeguards.",
  ],
  predictive: [
    /\b(predict|forecast|outlook|projection)\b/i,
    "Give a baseline, assumptions and uncertainty.",
  ],
  philosophical: [
    /\b(philosophy|meaning|consciousness|existence)\b/i,
    "Separate premises, interpretations and objections.",
  ],
  creative: [
    /\b(invent|imagine|creative|brainstorm|story|poem)\b/i,
    "Offer distinct possibilities; label speculation.",
  ],
  technical: [
    /\b(code|python|build|implement|circuit|qasm|qudit|qiskit|debug|fix)\b/i,
    "Give a reproducible implementation and test.",
  ],
  analytical: [
    /\b(explain|why|analyze|derive|evaluate|audit|verify|calculate)\b/i,
    "State the evidence, assumptions and a falsifiable check.",
  ],
  factual: [
    /\b(what|when|who|where|define|list|fact)\b/i,
    "Answer directly and separate known facts from unknowns.",
  ],
};
export const strategies = Object.keys(rules);
export const weights = {
  substance: 25,
  depth: 20,
  relevance: 30,
  creativity: 10,
  technical_accuracy: 15,
};

export function gel(values) {
  let total = 0;
  for (const [key, weight] of Object.entries(weights)) {
    const value = values[key];
    if (!Number.isFinite(value) || value < 0 || value > 100) throw new RangeError(key);
    total += weight * value;
  }
  return Math.round(total) / 100;
}

export function escort(prompt, policy = {}) {
  const matched = strategies.filter((k) => rules[k][0].test(prompt));
  if (!matched.length) matched.push("factual");
  const ranked = matched.sort((a, b) => (policy[b]?.weight ?? 1) - (policy[a]?.weight ?? 1));
  const strategy = ranked[0];
  return { strategy, matched: ranked, hint: "ESCORT " + strategy + ": " + rules[strategy][1] };
}

function concepts(text) {
  return [
    ...new Set(
      (text.toLowerCase().match(/[\p{L}\p{N}_-]{3,}/gu) || []).filter(
        (x) =>
          !/^(the|with|that|this|what|for|from|and|are|how|can|you|please|about|was|has|have|your|our|into|why|prior|user|assistant|conversation|instructions|unverified|not)$/.test(
            x,
          ),
      ),
    ),
  ].slice(0, 64);
}

// These are shallow proxies for ranking, not verification of correctness.
export function grade(prompt, text, auditOK = true) {
  const words = new Set(concepts(text));
  const query = concepts(prompt);
  const matches = query.filter((w) => words.has(w)).length;
  const dimensions = {
    substance: Math.min(100, words.size * 5),
    depth: Math.min(
      100,
      25 *
        (
          text.match(/\b(because|therefore|example|test|check|assume|if|since|however)\b|[=→]/gi) ||
          []
        ).length,
    ),
    relevance: query.length ? Math.round((100 * matches) / query.length) : 50,
    creativity: Math.min(
      100,
      25 * (text.match(/\b(option|alternative|instead|another|could|example)\b/gi) || []).length,
    ),
    technical_accuracy: !auditOK
      ? 0
      : /\b(test|evidence|unverified|uncertain|unknown|simulation|assumption)\b/i.test(text)
        ? 65
        : 50,
  };
  return {
    dimensions,
    gel: gel(dimensions),
    eligible: !!text.trim() && auditOK,
    kind: "heuristic",
  };
}

// One-turn trial, limited to a named strategy. Keep the incumbent on any regression.
export function evolve(policy = {}, key, sample, checksPassed = true) {
  if (!strategies.includes(key)) throw new RangeError("strategy");
  const old = policy[key] || { weight: 1, baseline: 0, count: 0 };
  const accepted =
    checksPassed &&
    sample.eligible &&
    Number.isFinite(sample.gel) &&
    sample.gel >= old.baseline &&
    sample.gel <= 100;
  const weight = accepted ? Math.min(1.25, old.weight + 0.025) : (old.checkpoint ?? old.weight);
  const next = accepted
    ? { weight, checkpoint: old.weight, baseline: sample.gel, count: old.count + 1 }
    : { weight, baseline: old.baseline, count: old.count + 1 };
  return { policy: { ...policy, [key]: next }, action: accepted ? "trial" : "rollback" };
}

export function retention(row, now) {
  const elapsed = Math.max(0, now - (row.lastRecall ?? row.ts));
  const stability = Math.max(1, Math.min(180, row.stability ?? 2));
  const strength = Math.exp(-elapsed / (DAY * stability));
  const tier =
    strength < 0.05
      ? "archive"
      : elapsed < 3600000
        ? "working"
        : stability >= 5
          ? "consolidated"
          : "short-term";
  return { strength, tier };
}

export function reinforce(row, now) {
  return {
    ...row,
    lastRecall: now,
    stability: Math.min(180, (row.stability ?? 2) * 1.75),
    recalls: (row.recalls ?? 0) + 1,
  };
}

// Source-backed, extractive dream synthesis. Never manufacture a new user fact.
// Recompute from surviving rows only, so deleting a source invalidates its digest.
export function selectMemories(rows, query, now = Date.now()) {
  const terms = new Set(concepts(query));
  const hits = [];
  for (const row of rows) {
    const line = row.summary || row.body || "";
    const shared = concepts(line).filter((w) => terms.has(w));
    if (!shared.length) continue;
    const { strength, tier } = retention(row, now);
    const score = shared.length * (0.1 + 0.9 * strength);
    hits.push({ row, line, shared, score, tier });
  }
  hits.sort((a, b) => b.score - a.score || b.row.ts - a.row.ts);
  const groups = new Map();
  for (const hit of hits) {
    if (now - hit.row.ts < DAY || hit.tier === "working") continue;
    for (const term of hit.shared) {
      if (!groups.has(term)) groups.set(term, []);
      groups.get(term).push(hit);
    }
  }
  const picked = [],
    ids = [],
    dreams = [];
  for (const hit of hits) {
    if (picked.length >= 3) break;
    if (ids.includes(hit.row.id)) continue;
    const group =
      hit.shared
        .map((k) => groups.get(k) || [])
        .filter((g) => g.includes(hit))
        .sort((a, b) => b.length - a.length)[0] || [];
    const members = group.filter((x) => !ids.includes(x.row.id)).slice(0, 3);
    if (members.length >= 2) {
      const sources = members.map((x) => x.row.id);
      dreams.push(sources);
      ids.push(...sources);
      picked.push(
        "Related excerpts: " +
          members.map((x) => x.line.replace(/\s+/g, " ").slice(0, 72)).join(" | "),
      );
    } else {
      picked.push(hit.line.slice(0, 420));
      ids.push(hit.row.id);
    }
  }
  return { picked, ids, dreams };
}
