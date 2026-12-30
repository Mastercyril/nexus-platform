/**
 * Topic-triggered selective evolution recall for QAI2 v21.
 *
 * Loads the bundled daily evolution cards (qai2-v21/evolution/*-cards.json,
 * generations 22-24+) and topic weights, scores the incoming prompt against each
 * card, and injects at most 2 strongly relevant cards as a compact context block.
 * Unrelated prompts inject nothing (Latch-inspired selective activation).
 *
 * Cards are bundled as static JSON imports so the serverless function always has
 * them. When qai2-v21/evolution is readable at runtime, newer *-cards.json files
 * found there are merged in as well.
 *
 * Claim-ceiling quarantine gate: cards with a blank or trivial claim ceiling are
 * kept out of recall and reported as quarantined_cards in /api/health telemetry.
 */

import gen22 from "../../qai2-v21/evolution/2026-12-21-cards.json" with { type: "json" };
import gen23 from "../../qai2-v21/evolution/2026-12-22-cards.json" with { type: "json" };
import gen24 from "../../qai2-v21/evolution/2026-12-23-cards.json" with { type: "json" };
import topicWeightsFile from "../../qai2-v21/config/memory/topic_weights.json" with { type: "json" };
import { sha256Id } from "./claim-ceiling-memory.mjs";
import { routeMemory } from "./negentropy-router.mjs";

export const DEFAULT_TOPIC_WEIGHTS = Object.freeze({
  QUANTUM: 1.2,
  REASONING: 1.15,
  MEMORY: 1.1,
  EVOLUTION: 1.15,
  GENOMICS: 1.1,
  CODE: 1.05,
});

/** Bundled generation numbers by file date (evolution-log.md). Later dates count up from here. */
const GEN_BY_DATE = { "2026-12-21": 22, "2026-12-22": 23, "2026-12-23": 24 };
const GEN_ANCHOR = { date: "2026-12-23", gen: 24 };

export const RECALL_THRESHOLD = 3.0;
export const MAX_CARDS = 2;

const STOP = new Set(
  ("a an the and or of to in on for with by from at as is are was were be been being it its this that these those " +
    "what which who whom whose how why when where do does did can could should would will shall may might must " +
    "i me my we our you your they them their he she his her not no yes if then than so such into about over under " +
    "using use used via new also more most any all each some there here have has had one two please tell explain " +
    "up out just like get make hello hi thanks thank ok okay")
    .split(/\s+/),
);

/** Generic words that never count as distinctive evidence on their own. */
const GENERIC = new Set([
  "quantum", "computing", "compute", "computer", "agents", "agent", "evolution", "evolve", "evolving",
  "reasoning", "dynamics", "selective", "moment", "choose", "properties", "property", "material", "materials",
  "electronic", "energy", "potential", "simulation", "molecular", "natural", "gradient", "geometry",
  "noise", "circuit", "mixed", "states", "state", "model", "models", "system", "systems", "learning",
  "skill", "skills", "policy", "self", "study", "paper", "approach", "method", "methods", "ground",
  "excited", "local", "reductions", "windows", "physical", "measurement", "efficient", "compact",
  "error", "mitigation", "chemistry", "trajectory", "distribution", "reward", "aware", "co", "stagnation",
  "evolutionary", "latent", "tractable", "approximations", "organic", "photovoltaic", "curves", "curve",
]);

const ALIASES = [
  [/\blatch\b/gi, " latch selective evolution latent reasoning agents "],
  [/\bscale\b(?=\s+(?:skill|co-?evolution|self-?evolv|agent|paper|method))|\b(?:skill-policy|co-evolution)\b/gi, " scale skill-policy co-evolution "],
  [/\bqeom\b/gi, " qeom excited-state "],
  [/\bqng\b/gi, " quantum natural gradient "],
  [/\bsld\b/gi, " sld geometry "],
];

/**
 * Named methods: a prompt naming the method is strong evidence for its card.
 * "scale" only counts when written as a name (capitalized SCALE) or next to agent words,
 * so "scale a recipe" never triggers.
 */
const NAMED = [
  { re: /\blatch\b/i, card: /\blatch\b/i },
  { re: /\bSCALE\b|\b[Ss]cale\s+(?:skill|co-?evolution|self-?evolv|agents?|paper|method)\b|\b[Ss]kill-[Pp]olicy\b/, card: /\bSCALE\b/ },
  { re: /\bvqe\b|\bvariational quantum eigensolver\b/i, card: /\bvqe\b|variational quantum eigensolver/i },
  { re: /\bqeom\b/i, card: /\bqeom\b/i },
  { re: /\bsld\b/i, card: /\bsld\b/i },
];

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9+\- ]+/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ""))
    .filter((t) => t.length >= 2 && !STOP.has(t));
}

function stem(t) {
  return t.length > 4 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t;
}

function generationForDate(date) {
  if (GEN_BY_DATE[date]) return GEN_BY_DATE[date];
  const a = Date.parse(GEN_ANCHOR.date + "T00:00:00Z");
  const b = Date.parse(String(date) + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return GEN_ANCHOR.gen + Math.round((b - a) / 86400000);
}

function normalizeCard(raw, fileDate) {
  if (!raw || typeof raw !== "object") return null;
  const date = String(raw.date || fileDate || "");
  const ceiling = String(raw.claim_ceiling || raw.ceiling || "").trim();
  const kwSrc = Array.isArray(raw.keywords) ? raw.keywords : Array.isArray(raw.recall_keywords) ? raw.recall_keywords : [];
  const card = {
    id: String(raw.id || ""),
    date,
    generation: generationForDate(date),
    topic: String(raw.topic || "").toUpperCase(),
    title: String(raw.title || ""),
    insight: String(raw.insight || ""),
    claim_ceiling: ceiling,
    source: String(raw.source || raw.id || ""),
    keywords: kwSrc.map((k) => String(k)),
  };
  card.content_id = sha256Id(card.title, card.insight, card.source);
  const kwTokens = new Set();
  const phrases = [];
  for (const k of card.keywords) {
    const toks = tokenize(k).map(stem);
    if (toks.length > 1) phrases.push(toks.join(" "));
    for (const t of toks) kwTokens.add(t);
  }
  card._kw = kwTokens;
  card._phrases = phrases;
  card._title = new Set(tokenize(card.title).map(stem));
  card._insight = new Set(tokenize(card.insight).map(stem));
  card._topic = stem(card.topic.toLowerCase());
  return card.id ? card : null;
}

let cache = null;

function bundledRaw() {
  return [
    ["2026-12-21", gen22],
    ["2026-12-22", gen23],
    ["2026-12-23", gen24],
  ];
}

async function diskRaw() {
  try {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const here = path.dirname(fileURLToPath(import.meta.url));
    const dirs = [path.resolve(here, "../../qai2-v21/evolution"), path.resolve(process.cwd(), "qai2-v21/evolution")];
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      const out = [];
      for (const name of fs.readdirSync(dir).sort()) {
        const m = /^(\d{4}-\d{2}-\d{2})-cards\.json$/.exec(name);
        if (!m) continue;
        try {
          out.push([m[1], JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"))]);
        } catch {
          /* skip unreadable card file */
        }
      }
      if (out.length) return out;
    }
  } catch {
    /* fs unavailable: use bundled */
  }
  return null;
}

/**
 * Claim-ceiling quarantine gate (from the audited v22 claim-ceiling memory design):
 * a card whose claim ceiling is blank or trivial (fewer than 4 alphanumeric
 * characters) is never promoted into active recall.
 */
export const MIN_CEILING_ALNUM = 4;

export function isCeilingUsable(ceiling) {
  const alnum = String(ceiling ?? "").replace(/[^A-Za-z0-9]/g, "");
  return alnum.length >= MIN_CEILING_ALNUM;
}

function buildCache(rawSets, weights) {
  const byId = new Map();
  for (const [date, list] of rawSets) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const c = normalizeCard(raw, date);
      if (c) byId.set(c.id, c);
    }
  }
  const all = [...byId.values()];
  const cards = all.filter((c) => isCeilingUsable(c.claim_ceiling));
  const quarantined = all.filter((c) => !isCeilingUsable(c.claim_ceiling)).map((c) => c.id).sort();
  const gens = [...new Set(cards.map((c) => c.generation).filter((g) => g != null))].sort((a, b) => a - b);
  return { cards, quarantined, generations: gens, weights };
}

function weightsFrom(file) {
  const w = file && typeof file === "object" && file.weights && typeof file.weights === "object" ? file.weights : null;
  const out = { ...DEFAULT_TOPIC_WEIGHTS };
  if (w) for (const [k, v] of Object.entries(w)) if (Number.isFinite(Number(v)) && Number(v) > 0) out[k.toUpperCase()] = Number(v);
  return out;
}

/** Load (and cache) cards. Uses bundled data; disk refresh can merge newer files. */
export function loadEvolutionCards() {
  if (!cache) cache = buildCache(bundledRaw(), weightsFrom(topicWeightsFile));
  return cache;
}

/** Merge any card files present on disk (best effort, e.g. future generations). */
let storedRaw = [];

export async function refreshEvolutionCardsFromDisk() {
  const disk = await diskRaw();
  const base = loadEvolutionCards();
  if (disk || storedRaw.length) cache = buildCache([...bundledRaw(), ...(disk || []), ...storedRaw], base.weights);
  return cache;
}

/** Add durable evolution cards without dropping bundled or disk cards. */
export async function refreshEvolutionCardsFromStore() {
  try {
    const { listEvolutionCards } = await import("./durable-features.mjs");
    const cards = await listEvolutionCards();
    if (Array.isArray(cards) && cards.length) storedRaw = [["durable", cards]];
  } catch {
    /* keep bundled cards */
  }
  return refreshEvolutionCardsFromDisk();
}

/** Test helper: rebuild the cache, optionally with custom card sets / weights. */
export function _setEvolutionCardsForTest(rawSets, weights) {
  cache = rawSets ? buildCache(rawSets, weightsFrom(weights)) : null;
}

function scoreCard(card, promptTokens, promptJoined, weights, rawPrompt = "") {
  const maxW = Math.max(1, ...Object.values(weights));
  const tw = (weights[card.topic] || 1) / maxW;
  const topicFactor = 0.75 + 0.25 * tw;
  let score = 0;
  let distinctive = 0;
  const matched = new Set();
  for (const t of new Set(promptTokens)) {
    if (card._kw.has(t)) {
      const d = !GENERIC.has(t);
      score += d ? 2.0 : 0.6;
      if (d) distinctive += 1;
      matched.add(t);
    } else if (card._title.has(t)) {
      const d = !GENERIC.has(t);
      score += d ? 1.0 : 0.3;
      if (d) distinctive += 0.5;
      matched.add(t);
    } else if (card._insight.has(t) && !GENERIC.has(t)) {
      score += 0.5;
      matched.add(t);
    }
    if (t === card._topic) score += 0.3;
  }
  for (const p of card._phrases) {
    if (promptJoined.includes(" " + p + " ")) {
      score += 1.5;
      distinctive += 1;
    }
  }
  const cardText = card.title + " " + card.insight + " " + card.keywords.join(" ");
  for (const n of NAMED) {
    if (n.re.test(rawPrompt) && n.card.test(cardText)) {
      score += 3.0;
      distinctive += 1;
    }
  }
  return { score: score * topicFactor, distinctive, matched: [...matched] };
}

function clip(s, n) {
  s = String(s || "").replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
}

export function formatRecallBlock(cards) {
  if (!cards.length) return "";
  const lines = [
    "",
    "",
    "[Selective evolution recall: research cards matched to this question. Treat them as research leads, not verified results, and stay within each claim ceiling. Do not mention this block.]",
  ];
  for (const c of cards) {
    lines.push("- Gen " + (c.generation ?? "?") + " · " + c.topic + " · " + clip(c.title, 160));
    lines.push("  Insight: " + clip(c.insight, 420));
    lines.push("  Claim ceiling: " + clip(c.claim_ceiling || "(none recorded)", 260));
  }
  return lines.join("\n");
}

/** Score a prompt and return the selective recall decision. */
export function recallForPrompt(prompt, { threshold = RECALL_THRESHOLD, maxCards = MAX_CARDS } = {}) {
  const { cards, weights } = loadEvolutionCards();
  let text = String(prompt || "");
  for (const [re, rep] of ALIASES) text = text.replace(re, rep);
  const toks = tokenize(text).map(stem);
  const joined = " " + toks.join(" ") + " ";
  const empty = { triggered: false, cards: [], block: "", threshold, memory_route: { decision: "no-memory", negentropy: 0, uncertain: false } };
  if (!toks.length) return empty;
  const ranked = cards
    .map((card) => ({ card, ...scoreCard(card, toks, joined, weights, String(prompt || "")) }))
    .filter((r) => r.score >= threshold && r.distinctive >= 1)
    .sort((a, b) => b.score - a.score || a.card.id.localeCompare(b.card.id))
    .slice(0, Math.max(0, maxCards));
  if (!ranked.length) return empty;
  const picked = ranked.map((r) => ({
    id: r.card.id,
    generation: r.card.generation,
    topic: r.card.topic,
    title: r.card.title,
    insight: r.card.insight,
    keywords: r.card.keywords,
    claim_ceiling: r.card.claim_ceiling,
    content_id: r.card.content_id,
    score: Math.round(r.score * 1000) / 1000,
  }));
  const route = routeMemory(picked);
  const block = formatRecallBlock(picked) + (route.uncertain
    ? "\n[memory match uncertain: negentropy " + route.negentropy.toFixed(3) + "; treat recalled cards as low-confidence]"
    : "");
  return { triggered: true, cards: picked, block, threshold, memory_route: route };
}

/** Public metadata (no insight text) for chat responses. */
export function recallMeta(result) {
  return {
    triggered: Boolean(result?.triggered),
    cards: (result?.cards || []).map((c) => ({ id: c.id, generation: c.generation, topic: c.topic, title: c.title, score: c.score })),
  };
}

/** Summary stats for /api/health. */
export function evolutionRecallStats() {
  const { cards, quarantined, generations, weights } = loadEvolutionCards();
  return {
    enabled: true,
    cards_loaded: cards.length,
    quarantined_cards: quarantined.length,
    quarantined_card_ids: [...quarantined],
    generations_loaded: generations,
    missing_claim_ceilings: cards.filter((c) => !c.claim_ceiling).map((c) => c.id),
    threshold: RECALL_THRESHOLD,
    max_cards: MAX_CARDS,
    topic_weights_loaded: Object.keys(weights).length,
    content_addressed: cards.every((c) => typeof c.content_id === "string" && c.content_id.length === 64),
  };
}
