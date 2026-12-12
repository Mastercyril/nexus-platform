// Learning signal that is safe to share: WHAT PEOPLE ASK that the published pages could not answer.
// It stores no visitor identity, no personal facts and no free text beyond a short, scrubbed question.
// The owner reviews these and writes the answers into a page; the harvester then teaches the model.
const PATH = "nexus-gaps/gaps.json";
const MAX = 400;
const PERSONAL = /\b(?:my name|call me|i live|i(?:'| a)m from|my (?:wife|husband|son|daughter|mother|father|boss|address|phone|email|number|password)|password|passcode|seed phrase|private key|api key|ssn|social security|credit card|cvv)\b|[\w.+-]+@[\w-]+\.[\w.]+|\b\d{7,}\b|\b[a-f0-9]{32,}\b|https?:\/\/\S+/i;

/** Make a question safe to keep, or return "" to drop it. */
export function scrubQuestion(q) {
  const s = String(q || "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (s.length < 12 || s.split(" ").length < 3) return "";
  if (PERSONAL.test(s)) return "";
  return s;
}
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

async function read(io) {
  try {
    const r = await io.get(PATH, { access: "private", useCache: false });
    if (!r || !r.stream) return [];
    return JSON.parse(await new Response(r.stream).text());
  } catch { return []; }
}
// Lazy: if the SDK is unavailable, only gap logging fails and chat is untouched.
const sdkIO = {
  get: async (p, o) => (await import("@vercel/blob")).get(p, o),
  put: async (p, b, o) => (await import("@vercel/blob")).put(p, b, o),
};

/** Record a question the knowledge index could not answer. Never throws. */
export async function noteGap(question, io = sdkIO) {
  try {
    const q = scrubQuestion(question); if (!q) return false;
    const list = await read(io), key = norm(q), hit = list.find((g) => g.key === key);
    if (hit) { hit.count += 1; hit.last = Date.now(); }
    else list.push({ key, q, count: 1, first: Date.now(), last: Date.now() });
    list.sort((a, b) => b.count - a.count || b.last - a.last);
    await io.put(PATH, JSON.stringify(list.slice(0, MAX)), { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true });
    return true;
  } catch { return false; }
}
export async function readGaps(io = sdkIO) { return read(io); }
