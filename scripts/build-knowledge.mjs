// Builds api/_lib/knowledge.json: a small, public, read-only index of what 13th Chamber
// has published (WordPress pages + the Q Genesis app). Shared by every visitor.
// It never contains visitor memory. Run:  node scripts/build-knowledge.mjs
import { writeFileSync } from "node:fs";

const WP = "https://13thchamberllc.com/wp-json/wp/v2";
const UA = { "User-Agent": "Mozilla/5.0 NexusKnowledge/1.0" };
const MAX_CHUNK = 900;      // characters per passage
const OVERLAP = 80;
const SKIP_SLUGS = new Set(["video-session", "aliveai", "aliveai-2", "cyrilq"]); // app shells with no prose

const SECRET = /(AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|\b[a-f0-9]{64}\b|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----)/gi;
const INJECT = /(ignore (?:all )?(?:previous|prior|above) (?:instructions|prompts)|disregard (?:the )?(?:system|previous)|new instructions:|reveal your (?:prompt|instructions))/gi;

const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&mdash;/g, "-").replace(/&ndash;/g, "-").replace(/&rsquo;|&lsquo;/g, "'").replace(/&rdquo;|&ldquo;/g, '"').replace(/&hellip;/g, "...");
export function clean(html) {
  return decode(String(html || "").replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<(br|\/p|\/h[1-6]|\/li|\/div)\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(SECRET, "[redacted]").replace(INJECT, "[removed]").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}
export function chunk(text, size = MAX_CHUNK, overlap = OVERLAP) {
  // Split into sentences so a fact is never separated from its qualifier ("on Solana. ... not a Solana transfer").
  const sentences = text.replace(/\n+/g, " \u0001 ").split(/(?<=[.!?])\s+(?=[A-Z0-9\u201c"(\[])|\s\u0001\s/).map((x) => x.trim()).filter(Boolean);
  const out = []; let cur = [];
  const len = (arr) => arr.join(" ").length;
  for (const sent of sentences) {
    const piece = sent.length > size * 1.5 ? sent.slice(0, size * 1.5) : sent; // guard against one giant run-on
    if (cur.length && len(cur) + piece.length + 1 > size) {
      out.push(cur.join(" ").trim());
      // carry the last sentence forward so each passage keeps its lead-in context
      cur = overlap > 0 && cur[cur.length - 1].length <= size / 2 ? [cur[cur.length - 1]] : [];
    }
    cur.push(piece);
  }
  if (cur.length && len(cur) > 40) out.push(cur.join(" ").trim());
  return out;
}

async function getJson(url) {
  const r = await fetch(url, { headers: UA });
  if (r.status === 400) return []; // WordPress answers 400 when the page number is past the end
  if (!r.ok) throw new Error(url + " " + r.status);
  return r.json();
}

const docs = [];
let page = 1;
while (true) {
  const rows = await getJson(`${WP}/pages?per_page=50&page=${page}&status=publish&_fields=slug,link,title,modified,content`);
  for (const r of rows) {
    if (SKIP_SLUGS.has(r.slug)) continue;
    const title = clean(r.title.rendered);
    const body = clean(r.content.rendered);
    if (body.length < 80) continue;
    docs.push({ source: "wordpress", slug: r.slug, url: r.link, title, modified: r.modified, text: body });
  }
  if (rows.length < 50) break;
  page++;
}

// Q Genesis: take its published entity descriptions from the app text, not its code.
try {
  const html = await (await fetch("https://13thchamberinc.puter.site/", { headers: UA })).text();
  const text = clean(html);
  if (text.length > 200) docs.push({ source: "q-genesis", slug: "q-genesis", url: "https://13thchamberinc.puter.site/", title: "Q Genesis Unified, 13th Chamber AI System", modified: new Date().toISOString(), text });
} catch { /* optional source */ }

const chunks = [];
for (const d of docs) {
  chunk(d.text).forEach((t, i) => chunks.push({ id: `${d.slug}#${i}`, source: d.source, url: d.url, title: d.title, text: t }));
}
const out = { version: 1, built: new Date().toISOString(), docs: docs.length, chunks };
writeFileSync("api/_lib/knowledge.json", JSON.stringify(out));
console.log(`indexed ${docs.length} documents into ${chunks.length} passages (${JSON.stringify(out).length} bytes)`);
