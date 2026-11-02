// Anti-loop guards for Nexus (shared by the runner, /api/qai2 stream proxy and tests).
// 1) near-duplicate replies: word-trigram Jaccard + normalized-prefix check vs the last few assistant replies
// 2) degenerate token repetition inside one reply (the same chunk looping): detect and cut
const norm = (s) => String(s || '').toLowerCase().replace(/[`*_#>\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
const toks = (s) => norm(s).match(/[a-z0-9']+/g) || [];
export function shingles(s, n = 3) {
  const t = toks(s); const out = new Set();
  if (t.length < n) { if (t.length) out.add(t.join(' ')); return out; }
  for (let i = 0; i <= t.length - n; i++) out.add(t.slice(i, i + n).join(' '));
  return out;
}
export function similarity(a, b) {
  const A = shingles(a), B = shingles(b); if (!A.size || !B.size) return 0;
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}
// returns {dup:boolean, score, index}
export function nearDuplicate(reply, previous = [], threshold = 0.6) {
  let best = { dup: false, score: 0, index: -1 };
  const r = norm(reply); if (r.length < 24) return best;
  previous.slice(-4).forEach((p, i) => {
    const pn = norm(p); if (!pn) return;
    let s = similarity(r, pn);
    if (r.slice(0, 160) === pn.slice(0, 160) && r.length > 80) s = Math.max(s, 0.9);
    if (s > best.score) best = { dup: s >= threshold, score: +s.toFixed(3), index: i };
  });
  return best;
}
// Degenerate repetition: a unit of 8..400 chars repeated >= minRepeats times back-to-back at the END of the text,
// or a single word/trigram making up most of the tail. Returns {degenerate, cutAt, unit}.
export function detectDegenerate(text, { minRepeats = 3, tail = 2400 } = {}) {
  const s = String(text || ''); if (s.length < 60) return { degenerate: false };
  const t = s.slice(-tail); const off = s.length - t.length;
  for (let L = 8; L <= Math.min(400, Math.floor(t.length / minRepeats)); L++) {
    const unit = t.slice(t.length - L); if (!unit.trim() || !/[a-z]/i.test(unit) || new Set(unit.replace(/\s/g, '')).size < 4) continue; // skip rules/separators like ==== or ----
    let k = 1, pos = t.length - L;
    while (pos - L >= 0 && t.slice(pos - L, pos) === unit) { k++; pos -= L; }
    if (k >= minRepeats && L * k >= 48) return { degenerate: true, cutAt: off + pos + L, unit: unit.slice(0, 60), repeats: k };
  }
  // word-level: last 60 words dominated by one trigram
  const w = toks(t).slice(-60);
  if (w.length >= 45) {
    const c = new Map(); for (let i = 0; i + 3 <= w.length; i++) { const g = w.slice(i, i + 3).join(' '); c.set(g, (c.get(g) || 0) + 1); }
    const [g, n] = [...c.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n >= 12) { const idx = s.toLowerCase().indexOf(g); return { degenerate: true, cutAt: idx >= 0 ? idx + g.length : s.length, unit: g, repeats: n }; }
  }
  return { degenerate: false };
}
export function cutDegenerate(text) {
  const d = detectDegenerate(text); if (!d.degenerate) return { text, cut: false };
  return { text: String(text).slice(0, d.cutAt).trimEnd() + ' …', cut: true, unit: d.unit, repeats: d.repeats };
}
export const NO_REPEAT = 'IMPORTANT: Your previous answer repeated an earlier reply. Do NOT repeat yourself. Give a fresh, different answer: new angle, new wording, address what the user actually asked now, and if you already answered, say so briefly and add something new.';
// generation caps shared by both models
export const CAPS = { max_tokens: 1200, chat_max_tokens: 2048, repeat_penalty: 1.15, repeat_last_n: 256, frequency_penalty: 0.4, presence_penalty: 0.3 };
