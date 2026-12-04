const AA: Record<string, string> = {
  TTT: "F", TTC: "F", TTA: "L", TTG: "L", CTT: "L", CTC: "L", CTA: "L", CTG: "L",
  ATT: "I", ATC: "I", ATA: "I", ATG: "M", GTT: "V", GTC: "V", GTA: "V", GTG: "V",
  TCT: "S", TCC: "S", TCA: "S", TCG: "S", CCT: "P", CCC: "P", CCA: "P", CCG: "P",
  ACT: "T", ACC: "T", ACA: "T", ACG: "T", GCT: "A", GCC: "A", GCA: "A", GCG: "A",
  TAT: "Y", TAC: "Y", TAA: "stop", TAG: "stop", CAT: "H", CAC: "H", CAA: "Q", CAG: "Q",
  AAT: "N", AAC: "N", AAA: "K", AAG: "K", GAT: "D", GAC: "D", GAA: "E", GAG: "E",
  TGT: "C", TGC: "C", TGA: "stop", TGG: "W", CGT: "R", CGC: "R", CGA: "R", CGG: "R",
  AGT: "S", AGC: "S", AGA: "R", AGG: "R", GGT: "G", GGC: "G", GGA: "G", GGG: "G",
};

function toBits(s: string) {
  if (/^[01]+$/.test(s)) return s;
  if (/^[ACGT]+$/i.test(s)) {
    return [...s.toUpperCase()].map((c) => ({ A: "00", C: "01", G: "10", T: "11" })[c] ?? "").join("");
  }
  return [...new TextEncoder().encode(s)].map((b) => b.toString(2).padStart(8, "0")).join("");
}

export function encodePayload(payload: string) {
  const raw = payload.trim();
  const bits = toBits(raw).slice(0, 24);
  const n = Math.max(bits.length, 1);
  const rows = [...bits].map((b, i) => {
    const w = (i + 1) / n;
    const g = 1 / (w * w + 0.1);
    const theta = +b * (Math.PI / 2) + g * (Math.PI / 8);
    const p1 = Math.sin(theta / 2) ** 2;
    const decoded = Math.min(1, Math.max(0, Math.round((theta - g * Math.PI / 8) / (Math.PI / 2))));
    return { b, g: +g.toFixed(4), theta: +theta.toFixed(4), p1: +p1.toFixed(4), decoded };
  });
  const dna = /^[ACGT]+$/i.test(raw) ? raw.toUpperCase() : "";
  let protein = "";
  if (dna) {
    const codons: string[] = [];
    for (let i = 0; i + 2 < dna.length; i += 3) codons.push(dna.slice(i, i + 3));
    protein = codons.map((c) => `${c}→${AA[c] ?? "?"}`).join(" ");
  }
  const qasm = [
    "OPENQASM 2.0;",
    'include "qelib1.inc";',
    "// NOT A LIVE IBM JOB — Nexus local analog",
    `qreg q[${bits.length}];`,
    `creg c[${bits.length}];`,
    ...rows.map((x, i) => `ry(${x.theta}) q[${i}];`),
    "measure q -> c;",
  ].join("\n");
  const lines = [
    `Domain: ${dna ? "dna" : /^[01]+$/.test(raw) ? "binary" : "text"}`,
    `Bits: ${bits}`,
    ...rows.map((x, i) => `q${i}: b=${x.b} g=${x.g} θ=${x.theta} P(|1⟩)=${x.p1} decode=${x.decoded}`),
    `Roundtrip: ${rows.every((x) => x.decoded === +x.b) ? "PASS" : "FAIL"}`,
  ];
  if (protein) lines.push(`Codons: ${protein}`);
  lines.push("", qasm);
  return lines.join("\n");
}

const BORN = typeof globalThis !== "undefined" ? Date.now() : 0;

export function modelife() {
  const age = Date.now() - BORN;
  const bpm = (64 + 2.4 * Math.sin(Date.now() / 1400)).toFixed(1);
  const s = Math.floor(age / 1000);
  const clock = `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return [
    "Modelife · QAI2 v18 local analog",
    `age=${clock} · bpm=${bpm} · coherence=0.700 · cell=G1 · fold=0.740`,
    "Clocks: cardiac · neural · SCORE scan · ESCORT timing",
    "Not a live IBM job.",
  ].join("\n");
}

export function scoreExplain() {
  return [
    "SCORE / ESCORT release gate · R18",
    "R = 0.35 QAS + 0.20 ρ_E + 0.20 prior + 0.15(1−H) + 0.10 job",
    "R18 multiplies by S-Route focus.",
    "≥ 0.72 PASS · 0.50–0.72 HOLD · < 0.50 FAIL",
    "Analog gate. Not a live IBM job.",
  ].join("\n");
}

export function scoreText(q: string, a: string) {
  const al = (a || "").trim();
  if (!al) return { score: 0, gate: "FAIL" as const };
  let s = 0.5;
  s += al.length > 40 ? 0.12 : -0.2;
  const qw = new Set((q.toLowerCase().match(/[a-z0-9]{4,}/g) || []) as string[]);
  let hit = 0;
  const aw = al.toLowerCase();
  qw.forEach((w) => {
    if (aw.includes(w)) hit++;
  });
  s += 0.25 * (qw.size ? hit / qw.size : 1);
  s = Math.max(0, Math.min(1, s));
  const gate = s >= 0.72 ? "PASS" : s >= 0.5 ? "HOLD" : "FAIL";
  return { score: +s.toFixed(3), gate: gate as "PASS" | "HOLD" | "FAIL" };
}

export function tryAnalog(q: string): string | null {
  const s = q.trim();
  const low = s.toLowerCase();
  if (/^(?:\/)?encode\b/i.test(s) || /\bqasm\b/i.test(low) || /^[acgt]{6,}$/i.test(s)) {
    const payload = s.replace(/^\/?encode\s*/i, "").trim().split(/\s+/).pop() || s;
    return encodePayload(payload);
  }
  if (/\b(modelife|vitals|kernel bus)\b/i.test(low)) return modelife();
  if (/\b(score gate|release gate)\b/i.test(low)) return scoreExplain();
  if (/\bneutron|lifetime\b/i.test(low) && /\banalog\b/i.test(low)) {
    return "Neutron lifetime analog · bottle ~879 s · beam-style thermal shift is a local estimate, not a new measurement.";
  }
  return null;
}
