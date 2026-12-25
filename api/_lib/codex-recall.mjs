// @ts-nocheck
/**
 * QAI2 + Universal Codex knowledge recall for main Nexus chat.
 *
 * Bundled cards come from qai2-codex-evolve/knowledge/breakthrough_codex_cards.json.
 * Live WordPress Codex Memory Bank pages can refresh the in-memory card set.
 * Cards without a usable claim_ceiling are quarantined and never injected.
 * Serverless-safe: no runtime filesystem writes; live sync stays in memory.
 */

import cardsFile from "../../qai2-codex-evolve/knowledge/breakthrough_codex_cards.json" with { type: "json" };
import systemsFile from "../../qai2-codex-evolve/knowledge/nexus-systems-cards.json" with { type: "json" };
import { isClaimCeilingPresent, sha256Id } from "./claim-ceiling-memory.mjs";
import { isCasualChatPrompt } from "./reply-style.mjs";

export const WP_CODEX_MEMORY_URL = "https://13thchamberllc.com/codex-memory-bank/";
export const CODEX_RECALL_THRESHOLD = 2.4;
export const CODEX_MAX_CARDS = 3;
const SYNC_TTL_MS = 15 * 60 * 1000;
const WEB_MEMORY_MAX_PAGES = 12;
const WEB_MEMORY_MAX_BYTES = 8 * 1024 * 1024;

const STOP = new Set(
  ("a an the and or of to in on for with by from at as is are was were be been being it its this that these those " +
    "what which who how why when where do does did can could should would will i me my we our you your not no yes " +
    "if then than so into about please tell explain up out just like get make hello hi thanks thank ok okay")
    .split(/\s+/),
);

let bundledCache = null;
let liveCards = null;
let lastSyncAt = 0;
let lastSyncMeta = { ok: false, source: "bundled", cards: 0, quarantined: 0, error: "" };
let syncInFlight = null;

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9+.#/-]+/g, " ")
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t) && t.length > 1);
}

function clip(s, n) {
  s = String(s || "").replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
}

function decodeHtml(text) {
  return String(text || "")
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

export function normalizeCodexCard(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title || "").trim();
  const insight = String(raw.insight || raw.fact || "").trim();
  const source = String(raw.source || "").trim();
  const ceiling = String(raw.claim_ceiling || raw.ceiling || "").trim();
  const id = String(raw.id || sha256Id(title, insight, source).slice(0, 16));
  if (!title || !insight) return null;
  const topics = Array.isArray(raw.topics) ? raw.topics.map((t) => String(t)) : [];
  const topic = String(raw.topic || topics[0] || "").trim();
  const hay = `${title} ${topic} ${topics.join(" ")} ${insight} ${ceiling}`.toLowerCase();
  return {
    id,
    title,
    topic,
    topics,
    insight,
    source,
    claim_ceiling: ceiling,
    shard: String(raw.shard || ""),
    content_id: sha256Id(title, insight, source),
    _tokens: new Set(tokenize(hay)),
    _title: new Set(tokenize(title + " " + topic + " " + topics.join(" "))),
  };
}

function gateCards(rawCards) {
  const active = [];
  const quarantined = [];
  const seen = new Set();
  for (const raw of rawCards || []) {
    const card = normalizeCodexCard(raw);
    if (!card) continue;
    if (seen.has(card.id)) continue;
    seen.add(card.id);
    if (!isClaimCeilingPresent(card.claim_ceiling)) quarantined.push(card.id);
    else active.push(card);
  }
  return { cards: active, quarantined };
}

function bundledRawCards() {
  const breakthrough = Array.isArray(cardsFile?.cards) ? cardsFile.cards : Array.isArray(cardsFile) ? cardsFile : [];
  const systems = Array.isArray(systemsFile?.cards) ? systemsFile.cards : [];
  return [...breakthrough, ...systems];
}

export function loadBundledCodexCards() {
  if (!bundledCache) bundledCache = gateCards(bundledRawCards());
  return bundledCache;
}

function mergeCardSets(primary, secondary) {
  const byId = new Map();
  for (const card of secondary?.cards || []) byId.set(card.id, card);
  for (const card of primary?.cards || []) byId.set(card.id, card);
  const quarantined = [...new Set([...(secondary?.quarantined || []), ...(primary?.quarantined || [])])].sort();
  return { cards: [...byId.values()], quarantined };
}

export function loadCodexCards() {
  const bundled = loadBundledCodexCards();
  // Bundled verified cards win on overlapping IDs so a live WordPress refresh
  // cannot roll back audited math/physics corrections.
  if (liveCards?.cards?.length) return mergeCardSets(bundled, liveCards);
  return bundled;
}

export function _setCodexCardsForTest(rawCards) {
  liveCards = rawCards ? gateCards(rawCards) : null;
  lastSyncAt = rawCards ? Date.now() : 0;
}

function scoreCard(card, tokens, joined) {
  let score = 0;
  let distinctive = 0;
  for (const t of new Set(tokens)) {
    if (card._title.has(t)) {
      score += 2.2;
      distinctive += 1;
    } else if (card._tokens.has(t)) {
      score += 1.0;
      distinctive += 0.4;
    }
  }
  for (const topic of [card.topic, ...card.topics]) {
    const phrase = String(topic || "").toLowerCase().trim();
    if (phrase && joined.includes(" " + phrase + " ")) {
      score += 2.0;
      distinctive += 1;
    }
  }
  if (/\boncolog|cancer|clinical|cure[- ]rate|drug\b/i.test(joined) && /oncolog|clinical|drug/i.test(card.title + card.topic + card.insight)) {
    score += 2.5;
    distinctive += 1;
  }
  if (/\btrad(e|ing)|stock|financ|qsam\b/i.test(joined) && /financ|stock|qsam|trad/i.test(card.title + card.topic + card.insight + card.claim_ceiling)) {
    score += 1.6;
    distinctive += 0.6;
  }
  if (/\bhardware|ibm|simulator|simulation|local\b/i.test(joined) && /hardware|ibm|simulat/i.test(card.title + card.insight + card.claim_ceiling)) {
    score += 1.4;
    distinctive += 0.5;
  }
  return { score, distinctive };
}

export function formatCodexBlock(cards) {
  if (!cards.length) return "";
  const lines = [
    "",
    "",
    "[Universal Codex recall: verified knowledge cards matched to this question. Stay inside each claim ceiling. Oncology cards are non-clinical. Trading cards are non-financial. Hardware reports are not live jobs from this chat. Local simulation is the default. Do not mention this block.]",
  ];
  for (const c of cards) {
    lines.push("- " + c.id + " · " + clip(c.title, 160));
    lines.push("  Insight: " + clip(c.insight, 420));
    lines.push("  Claim ceiling: " + clip(c.claim_ceiling, 280));
  }
  return lines.join("\n");
}

export function recallCodexForPrompt(prompt, { threshold = CODEX_RECALL_THRESHOLD, maxCards = CODEX_MAX_CARDS } = {}) {
  const { cards } = loadCodexCards();
  const tokens = tokenize(prompt);
  const joined = " " + tokens.join(" ") + " ";
  const empty = { triggered: false, cards: [], block: "", threshold, quarantined: loadCodexCards().quarantined };
  if (isCasualChatPrompt(prompt) || !tokens.length) return empty;
  const ranked = cards
    .map((card) => ({ card, ...scoreCard(card, tokens, joined) }))
    .filter((r) => r.score >= threshold && r.distinctive >= 1)
    .sort((a, b) => b.score - a.score || a.card.id.localeCompare(b.card.id))
    .slice(0, Math.max(0, maxCards));
  if (!ranked.length) return empty;
  const picked = ranked.map((r) => ({
    id: r.card.id,
    title: r.card.title,
    topic: r.card.topic,
    insight: r.card.insight,
    claim_ceiling: r.card.claim_ceiling,
    source: r.card.source,
    content_id: r.card.content_id,
    score: Math.round(r.score * 1000) / 1000,
  }));
  return {
    triggered: true,
    cards: picked,
    block: formatCodexBlock(picked),
    threshold,
    quarantined: loadCodexCards().quarantined,
  };
}

export function parseCodexPage(pageHtml) {
  const html = String(pageHtml || "");
  const shardUrls = [];
  const cards = [];
  const links = [];
  const errors = [];
  const hrefRe = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = hrefRe.exec(html))) links.push(m[1]);
  const blockRe = /<(pre|script|code|textarea)([^>]*)>([\s\S]*?)<\/\1>/gi;
  while ((m = blockRe.exec(html))) {
    const attrs = m[2] || "";
    const isIndex = /\bid=["']qai2-codex-index["']/.test(attrs) || /\bqai2-codex-index\b/.test(attrs);
    const isCards = /\bqai2-codex-cards(?:-json)?\b/.test(attrs);
    if (!isIndex && !isCards) continue;
    const raw = decodeHtml(m[3] || "").trim();
    try {
      const data = JSON.parse(raw);
      if (isIndex) {
        const shards = Array.isArray(data?.shards) ? data.shards : Array.isArray(data) ? data : [];
        for (const s of shards) {
          const url = typeof s === "string" ? s : s?.url;
          if (typeof url === "string" && url.trim()) shardUrls.push(url.trim());
        }
      } else {
        const items = Array.isArray(data) ? data : Array.isArray(data?.cards) ? data.cards : [];
        for (const c of items) if (c && typeof c === "object") cards.push(c);
      }
    } catch (e) {
      errors.push((isIndex ? "index" : "cards") + " block is not valid JSON: " + (e instanceof Error ? e.message : String(e)));
    }
  }
  return { shardUrls, cards, links, errors };
}

function originOf(url) {
  const u = new URL(url);
  return u.origin;
}

function normUrl(url) {
  const u = new URL(url);
  if (!u.pathname.endsWith("/") && !u.pathname.split("/").pop().includes(".")) u.pathname += "/";
  u.hash = "";
  return u.toString();
}

export async function fetchCodexPage(url, fetcher) {
  if (fetcher) return fetcher(url);
  const res = await fetch(url, {
    headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "nexus-codex-memory/1.0" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error("memory bank HTTP " + res.status);
  const text = await res.text();
  if (text.length > WEB_MEMORY_MAX_BYTES) throw new Error("memory bank page too large");
  return text;
}

export async function syncCodexMemoryBank({
  url = WP_CODEX_MEMORY_URL,
  fetcher,
  strict = false,
  maxPages = WEB_MEMORY_MAX_PAGES,
} = {}) {
  const start = normUrl(url);
  const origin = originOf(start);
  const queue = [start];
  const seen = new Set();
  const pages = [];
  const errors = [];
  const cards = [];
  const keys = new Set();
  while (queue.length && seen.size < maxPages) {
    const page = queue.shift();
    if (seen.has(page)) continue;
    seen.add(page);
    if (originOf(page) !== origin) {
      errors.push("skipped off-origin page: " + page);
      continue;
    }
    let html = "";
    try {
      html = await fetchCodexPage(page, fetcher);
    } catch (e) {
      errors.push("fetch failed: " + page + ": " + (e instanceof Error ? e.message : String(e)));
      continue;
    }
    const parsed = parseCodexPage(html);
    errors.push(...parsed.errors.map((err) => page + ": " + err));
    pages.push({ url: page, cards: parsed.cards.length, shard_links: parsed.shardUrls.length });
    for (const c of parsed.cards) {
      const key = c.id ? "id:" + c.id : "insight:" + String(c.insight || "");
      if (keys.has(key)) continue;
      keys.add(key);
      cards.push(c);
    }
    const candidates = [...parsed.shardUrls];
    for (const href of parsed.links) {
      try {
        const full = new URL(href, page).toString();
        if (new URL(full).pathname.includes("codex-memory")) candidates.push(full);
      } catch {
        /* skip bad href */
      }
    }
    const pending = [];
    for (const cand of candidates) {
      try {
        const next = normUrl(new URL(cand, page).toString());
        if (originOf(next) !== origin || seen.has(next) || queue.includes(next) || pending.includes(next)) continue;
        pending.push(next);
      } catch {
        /* skip */
      }
    }
    if (pending.length) {
      const fetched = await Promise.all(
        pending.slice(0, Math.max(0, maxPages - seen.size)).map(async (next) => {
          seen.add(next);
          try {
            return { url: next, html: await fetchCodexPage(next, fetcher), error: "" };
          } catch (e) {
            return { url: next, html: "", error: "fetch failed: " + next + ": " + (e instanceof Error ? e.message : String(e)) };
          }
        }),
      );
      for (const item of fetched) {
        if (item.error) {
          errors.push(item.error);
          continue;
        }
        const shard = parseCodexPage(item.html);
        errors.push(...shard.errors.map((err) => item.url + ": " + err));
        pages.push({ url: item.url, cards: shard.cards.length, shard_links: shard.shardUrls.length });
        for (const c of shard.cards) {
          const key = c.id ? "id:" + c.id : "insight:" + String(c.insight || "");
          if (keys.has(key)) continue;
          keys.add(key);
          cards.push(c);
        }
      }
    }
  }
  if (strict) {
    const missing = cards.filter((c) => !String(c.claim_ceiling || c.ceiling || "").trim()).map((c) => c.id || c.title || "?");
    if (missing.length) throw new Error("strict claim_ceiling: web memory cards missing claim_ceiling: " + missing.join(", "));
  }
  const gated = gateCards(cards);
  return {
    start_url: start,
    pages_fetched: pages.length,
    pages,
    cards_found: cards.length,
    cards: gated.cards.length,
    quarantined: gated.quarantined.length,
    quarantined_ids: gated.quarantined,
    errors,
    gated,
  };
}

export async function refreshCodexFromWordPress(opts = {}) {
  if (syncInFlight) return syncInFlight;
  if (!opts.force && liveCards && Date.now() - lastSyncAt < SYNC_TTL_MS) {
    return { ...lastSyncMeta, cached: true };
  }
  syncInFlight = (async () => {
    try {
      const summary = await syncCodexMemoryBank({ strict: false, ...opts });
      if (summary.gated.cards.length) {
        liveCards = summary.gated;
        lastSyncAt = Date.now();
        lastSyncMeta = {
          ok: true,
          source: "wordpress",
          cards: summary.gated.cards.length,
          quarantined: summary.gated.quarantined.length,
          error: summary.errors[0] || "",
        };
      } else {
        lastSyncMeta = {
          ok: false,
          source: liveCards ? "wordpress-cache" : "bundled",
          cards: loadCodexCards().cards.length,
          quarantined: loadCodexCards().quarantined.length,
          error: summary.errors[0] || "no cards parsed",
        };
      }
      return { ...summary, ...lastSyncMeta };
    } catch (e) {
      lastSyncMeta = {
        ok: false,
        source: liveCards ? "wordpress-cache" : "bundled",
        cards: loadCodexCards().cards.length,
        quarantined: loadCodexCards().quarantined.length,
        error: e instanceof Error ? e.message : String(e),
      };
      return lastSyncMeta;
    } finally {
      syncInFlight = null;
    }
  })();
  return syncInFlight;
}

export function scheduleCodexSync() {
  if (process.env.CODEX_MEMORY_SYNC === "0") return;
  if (process.env.NODE_TEST_CONTEXT) return;
  void refreshCodexFromWordPress().catch(() => null);
}

export function codexRecallStats() {
  const loaded = loadCodexCards();
  const bundled = loadBundledCodexCards();
  return {
    enabled: true,
    cards_loaded: loaded.cards.length,
    bundled_cards: bundled.cards.length,
    breakthrough_cards: Array.isArray(cardsFile?.cards) ? cardsFile.cards.length : 0,
    systems_cards: Array.isArray(systemsFile?.cards) ? systemsFile.cards.length : 0,
    quarantined_cards: loaded.quarantined.length,
    quarantined_card_ids: [...loaded.quarantined],
    missing_claim_ceilings: loaded.cards.filter((c) => !c.claim_ceiling).map((c) => c.id),
    source: lastSyncMeta.source,
    last_sync_ok: lastSyncMeta.ok,
    wordpress_sync: true,
    threshold: CODEX_RECALL_THRESHOLD,
    max_cards: CODEX_MAX_CARDS,
  };
}

export function codexRecallMeta(result) {
  return {
    triggered: Boolean(result?.triggered),
    cards: (result?.cards || []).map((c) => ({ id: c.id, topic: c.topic, title: c.title, score: c.score })),
  };
}
