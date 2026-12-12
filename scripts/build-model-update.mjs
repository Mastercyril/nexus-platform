// Turns the harvested, approved pages into two artifacts:
//   1) qai2-v21/ollama/qai2-knowledge.txt    a compact fact sheet to append to the Modelfile SYSTEM block
//   2) qai2-v21/foundation/data/qa_pairs.md  question and answer pairs for QFoundation-Mini and any later fine-tune
// Run after scripts/harvest-corpus.mjs. No network, no model call, fully reproducible.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

mkdirSync("qai2-v21/ollama", { recursive: true });
mkdirSync("qai2-v21/foundation/data", { recursive: true });

const rows = readFileSync("qai2-v21/foundation/data/harvest/harvest.jsonl", "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const FACT_BUDGET = 6000; // characters: keeps the system prompt small enough for a 3B model

const sents = (t) => (t.match(/[A-Z0-9][^.!?\n]{30,240}[.!?]/g) || []).map((s) => s.trim());
const FILLER = /^(this is (an?|the) [a-z -]*(rebuild|page|site|app|build|prototype)|welcome|click|open |use the |see |read )/i;
const score = (s) => (/\b(is|are|was|were|uses?|means?|supports?|requires?|holds?|issues?|signs?|stores?)\b/i.test(s) ? 2 : 0) + (/\d/.test(s) ? 1 : 0) + (/\b(QSAM|QBTC|qchain|Nexus|QAI2|wallet|airdrop|token)\b/.test(s) ? 2 : 0);

// 1) fact sheet: best declarative sentences per page, deduplicated, capped
const seen = new Set(); const lines = [];
for (const r of rows) {
  const best = sents(r.text).filter((x) => r.text.includes(x)).map((s) => [score(s), s]).sort((a, b) => b[0] - a[0]).slice(0, 2);
  for (const [sc, s] of best) { const k = s.toLowerCase().replace(/\W+/g, " ").slice(0, 80); if (sc < 3 || seen.has(k) || FILLER.test(s) || /\[(email|redacted|removed)\]/.test(s) || !/\d|\b(QSAM|QBTC|qchain|Solana|wallet|Nexus|QAI2|token|supply|node|chain)\b/i.test(s)) continue; seen.add(k); lines.push(`- ${s} (${r.title})`); }
}
let sheet = "", used = 0;
for (const l of lines) { if (used + l.length > FACT_BUDGET) break; sheet += l + "\n"; used += l.length + 1; }
writeFileSync("qai2-v21/ollama/qai2-knowledge.txt", `PUBLISHED FACTS (from 13th Chamber's own pages; if a question goes beyond these, say you do not know)\n${sheet}`);

// 2) Q/A pairs: each title becomes a question, its opening passage the answer
const qa = [];
for (const r of rows) {
  const lead = sents(r.text).filter((x) => r.text.includes(x)).slice(0, 3).join(" ").slice(0, 600);
  if (lead.length < 80 || !r.title || r.title.length < 4) continue;
  qa.push(`Q: What does 13th Chamber say about ${r.title.replace(/[?:]+$/, "")}?\nA: ${lead}`);
}
writeFileSync("qai2-v21/foundation/data/qa_pairs.md", qa.join("\n\n") + "\n");
console.log(`fact sheet: ${lines.length} candidate lines, ${used} chars used of ${FACT_BUDGET}`);
console.log(`qa pairs: ${qa.length}`);
