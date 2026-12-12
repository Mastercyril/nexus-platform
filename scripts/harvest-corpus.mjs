// Harvest approved 13th Chamber pages into training-ready files.
//   node scripts/harvest-corpus.mjs            -> writes qai2-v21/foundation/data/harvest/*.md and harvest.jsonl
// Only sources and pages listed in scripts/corpus-allowlist.json are used. Nothing is guessed.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";

const cfg = JSON.parse(readFileSync(new URL("./corpus-allowlist.json", import.meta.url), "utf8"));
const UA = { "User-Agent": "Mozilla/5.0 NexusHarvest/1.0" };
const OUT = "qai2-v21/foundation/data/harvest";

const SECRET = /(AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|\b[a-f0-9]{64}\b|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----)/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const INJECT = /(ignore (?:all )?(?:previous|prior|above) (?:instructions|prompts)|disregard (?:the )?(?:system|previous)|new instructions:|reveal your (?:prompt|instructions))/gi;

const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&mdash;|&ndash;/g, "-").replace(/&rsquo;|&lsquo;/g, "'").replace(/&rdquo;|&ldquo;/g, '"').replace(/&hellip;/g, "...");
export function clean(html) {
  return decode(String(html || "").replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<(br|\/p|\/h[1-6]|\/li|\/div)\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(SECRET, "[redacted]").replace(EMAIL, "[email]").replace(INJECT, "[removed]").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}
/** Share of tokens that look like CSS/JS rather than prose. */
export function codeRatio(t) {
  const toks = t.split(/\s+/).filter(Boolean); if (!toks.length) return 1;
  return toks.filter((x) => /(px|rgba?\(|;\s*\}|[{}]|function\(|=>|window\.|gb_|\bvar\b|\)\{)/.test(x)).length / toks.length;
}
export function sentences(t) { return (t.match(/[A-Z][^.!?\n]{25,220}[.!?]/g) || []).length; }

const BOILERPLATE = /(welcome to wordpress|this is a sample (post|page)|edit or delete it|lorem ipsum|hello world!|just another wordpress site|site title|coming soon)/i;
export function judge(text, rule) {
  if (BOILERPLATE.test(text.slice(0, 600))) return "placeholder or boilerplate";
  if (text.length < (rule.minChars ?? 250)) return "thin";
  if (text.length > (rule.maxChars ?? 40000)) return "too large (likely a saved web page)";
  if (codeRatio(text) > (rule.maxCodeRatio ?? 0.04)) return "code or markup";
  if (sentences(text) < (rule.minSentences ?? 3)) return "no real sentences";
  return "";
}

async function getJson(url) {
  const r = await fetch(url, { headers: UA });
  if (r.status === 400 || r.status === 404) return [];
  if (!r.ok) throw new Error(url + " " + r.status);
  return r.json();
}
async function all(base, kind) {
  const rows = []; let page = 1;
  while (true) {
    const d = await getJson(`${base}/${kind}?per_page=100&page=${page}&status=publish&_fields=slug,link,title,modified,content`);
    rows.push(...d); if (d.length < 100) break; page++;
  }
  return rows;
}

rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const report = { built: new Date().toISOString(), sources: [], kept: 0, dropped: {} };
const pairs = [];

for (const src of cfg.sources) {
  const rule = { ...cfg.defaults, ...src };
  const rows = [...(await all(src.api, "pages")), ...(src.posts ? await all(src.api, "posts") : [])];
  const allow = src.slugs ? new Set(src.slugs) : null, deny = new Set(src.skipSlugs || []);
  let kept = 0; const drop = {};
  for (const r of rows) {
    if (deny.has(r.slug) || (allow && !allow.has(r.slug))) { drop["not on allowlist"] = (drop["not on allowlist"] || 0) + 1; continue; }
    if (src.modifiedAfter && r.modified < src.modifiedAfter) { drop["older than cutoff"] = (drop["older than cutoff"] || 0) + 1; continue; }
    const title = clean(r.title.rendered), body = clean(r.content.rendered);
    const why = judge(body, rule);
    if (why) { drop[why] = (drop[why] || 0) + 1; continue; }
    writeFileSync(`${OUT}/${src.name}__${r.slug}.md`, `# ${title}\nSource: ${r.link}\n\n${body}\n`);
    pairs.push({ source: src.name, url: r.link, title, text: body });
    kept++;
  }
  report.sources.push({ name: src.name, scanned: rows.length, kept, dropped: drop });
  report.kept += kept;
}
writeFileSync(`${OUT}/harvest.jsonl`, pairs.map((p) => JSON.stringify(p)).join("\n") + "\n");
writeFileSync(`${OUT}/REPORT.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
