/* Q-Token codec for Puter / browser. Same formulas as engine/qtoken.py */
(function (root) {
  const PI = Math.PI;
  const DEFAULT_GF = 1.058;

  function sha256bytes(str) {
    // lightweight FNV-1a + expand; browser SHA-256 is async so we keep analog hash
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const bits = [];
    let x = h >>> 0;
    for (let i = 0; i < 16; i++) {
      bits.push((x >> (i % 32)) & 1);
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    }
    return bits;
  }

  function theta(bit, g) {
    return bit * (PI / 2) + g * (PI / 8);
  }
  function qsamG(i, n) {
    const w = (i + 1) / Math.max(n, 1);
    return 1 / (w * w + 0.1);
  }
  function decodeBit(th, g) {
    return (th - g * (PI / 8)) / (PI / 2) < 0.5 ? 0 : 1;
  }

  function encode(text, mode) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const src = words.length ? words : [""];
    return src.map((word) => {
      const bits = /^[01]+$/.test(word) ? word.split("").map(Number) : sha256bytes(word);
      const n = bits.length;
      const gs = mode === "qsam" ? bits.map((_, i) => qsamG(i, n)) : bits.map(() => DEFAULT_GF);
      const thetas = bits.map((b, i) => theta(b, gs[i]));
      return {
        text: word,
        bits,
        thetas,
        g_factors: gs,
        decoded_bits: thetas.map((t, i) => decodeBit(t, gs[i])),
        p1: thetas.map((t) => Math.sin(t / 2) ** 2),
        qasm: toQasm(thetas),
      };
    });
  }

  function toQasm(thetas) {
    const n = thetas.length;
    const lines = [
      "OPENQASM 2.0;",
      'include "qelib1.inc";',
      `qreg q[${n}];`,
      `creg c[${n}];`,
      "// NOT A LIVE IBM JOB — 13th Chamber analog",
    ];
    thetas.forEach((t, i) => lines.push(`ry(${t.toFixed(8)}) q[${i}];`));
    lines.push("measure q -> c;");
    return lines.join("\n");
  }

  function qas(tokens) {
    if (!tokens.length) return 0;
    const fid = tokens.reduce((s, t) => {
      const p1 = t.p1.reduce((a, b) => a + b, 0) / t.p1.length;
      return s + Math.max(0, 1 - Math.abs(p1 - 0.5));
    }, 0) / tokens.length;
    return Math.max(0, Math.min(1, 0.45 * fid + 0.25 * 0.8 + 0.30 * 0.918));
  }

  const ENTITIES = ["NEXUS","ORACLE","GENESIS","CODEX","XOALPHA","OPUS"];
  const MODEL_FOR = {
    NEXUS: "gemini-2.0-flash",
    ORACLE: "claude-sonnet-4-6",
    GENESIS: "gpt-4o",
    CODEX: "gpt-5-nano",
    XOALPHA: "gpt-5-nano",
    OPUS: "claude-sonnet-4-6"
  };
  function softmax(cues, lam) {
    lam = lam == null ? 2.4 : lam;
    const vals = Object.values(cues);
    const mx = Math.max.apply(null, vals);
    const ex = {};
    let z = 0;
    Object.keys(cues).forEach((k) => {
      ex[k] = Math.exp(lam * (cues[k] - mx));
      z += ex[k];
    });
    const out = {};
    Object.keys(ex).forEach((k) => { out[k] = ex[k] / (z || 1); });
    return out;
  }
  function entropy(p) {
    return Object.values(p).reduce((h, x) => x > 1e-12 ? h - x * Math.log(x) : h, 0);
  }
  function sroute(text) {
    const s = String(text || "").toLowerCase();
    const cues = {};
    ENTITIES.forEach((e) => { cues[e] = 1; });
    const lex = {
      NEXUS: ["quantum","ibm","qubit","score","escort","qsam"],
      ORACLE: ["meaning","why","ethic","soul","conscious"],
      GENESIS: ["learn","teach","gui","puter","modelife"],
      CODEX: ["theta","codex","encode","qasm","q-token","qtoken"],
      XOALPHA: ["xo alpha","xo-alpha","agent","debug","standalone"],
      OPUS: ["analyze","patent","strategy","compare"]
    };
    Object.keys(lex).forEach((e) => {
      cues[e] += 0.35 * lex[e].filter((w) => s.indexOf(w) >= 0).length;
    });
    const probs = softmax(cues);
    const h = entropy(probs);
    const focus = 1 - h / Math.log(ENTITIES.length);
    const toks = encode(text || "Q", "codex");
    const q = qas(toks);
    const R = 0.35 * q + 0.20 * 0.4 + 0.20 * 0.8 + 0.15 * (1 - Math.min(1, h / 2)) + 0.10 * 0.85;
    const R18 = Math.max(0, Math.min(1, R * (1 + 0.04 * focus)));
    const ranked = Object.keys(probs).map((k) => [k, probs[k]]).sort((a, b) => b[1] - a[1]);
    return {
      version: "19.0.0",
      winner: ranked[0][0],
      p_win: ranked[0][1],
      probs,
      qas: q,
      R,
      R18,
      focus,
      model: MODEL_FOR[ranked[0][0]],
      ibm_live: false
    };
  }

  root.QTokenJS = { encode, qas, theta, sroute, DEFAULT_GF, PI };
})(typeof window !== "undefined" ? window : globalThis);
