/**
 * Q-Genesis & Q Modular Skills, 6-Entity S-Route, Q-Token Phase Router,
 * and Anti-Hallucination Verification Gate for Nexus / QAI2.
 *
 * Keeps prompts lean (token-efficient) by loading only the 1-2 skills matched
 * to the user's request, while enforcing 13th Chamber evidence discipline.
 */

const PI = Math.PI;

export const ENTITIES = ["NEXUS", "ORACLE", "GENESIS", "CODEX", "XOALPHA", "OPUS"];
export const JOBS = ["qubit", "neutron", "kras", "codex", "agent", "chat"];

const ENTITY_PATTERNS = {
  NEXUS: /\b(quantum|qubit|qasm|ibm|torino|marrakesh|fez|kingston|qsam|escort|score|qels|arqq|chsh|entangl|superposition|circuit|physics|muon|neutron|kras|drug|molecule|biology)\b/i,
  CODEX: /\b(code|python|javascript|typescript|qiskit|html|css|sql|bug|fix|build|compile|math|formula|equation|pi-codex|universal codex|algorithm|api|github|vercel)\b/i,
  XOALPHA: /\b(agent|grok-?bot|schedule|automate|workflow|website|deploy|bridge|mcp|connector|extension|browser|task|multi-ai|team)\b/i,
  GENESIS: /\b(memory|remember|thread|recall|evolve|learn|nexus number|puter|wordpress|data center|bank|history|q-?genesis)\b/i,
  ORACLE: /\b(philosophy|strategy|vision|meaning|consciousness|future|plan|roadmap|ethics|purpose|dream|universe)\b/i,
  OPUS: /\b(analyze|audit|verify|hallucinat|evidence|compare|critique|deep dive|research|paper|patent|review)\b/i,
};

const JOB_PATTERNS = {
  qubit: /\b(qubit|qasm|circuit|ibm|torino|fez|marrakesh|kingston|sampler|estimator|bell|ghz|chsh|qsam|qels|arqq)\b/i,
  neutron: /\b(neutron|muon|particle|decay|fermilab|physics|black hole)\b/i,
  kras: /\b(kras|cancer|drug|aspirin|molecule|affinity|protein|biology|docking)\b/i,
  codex: /\b(codex|pi-codex|formula|theta|phase|encode|decode|q-?token|score|escort)\b/i,
  agent: /\b(agent|build|website|deploy|schedule|task|mcp|connector|bridge|grok-?bot)\b/i,
};

export const QGENESIS_SKILLS = [
  {
    id: "qgenesis-quantum-stack",
    name: "Q-Genesis Quantum Full Stack",
    triggers: /\b(quantum|qubit|qasm|qiskit|ibm|torino|fez|marrakesh|kingston|qsam|escort|score|qels|arqq|phase modulation|pi-codex|universal codex|fibonacci|figure-eight|knot|radial-9|chsh|superposition|entangl|circuit|kras|muon)\b/i,
    instructions:
      "SKILL [Q-Genesis Quantum Stack]: Apply 13th Chamber frameworks (QSAM, ESCORT, SCORE, QELS, ARQQ, Phase Modulation, Universal Codex theta_i = b_i*pi/2 + g_i*pi/8, " +
      "and Universal Codex Pi radial-9 D_9 = 1 + floor(9(r-r_p)/(r_a-r_p)), Fibonacci weighting, and figure-eight knot 4_1 eight-sector descriptors). " +
      "When the user asks for an IBM Quantum experiment, output clean runnable OpenQASM 3 or Qiskit code compatible with /api/quantum (Sampler/Estimator). " +
      "Always label outputs clearly as: (1) Live IBM Hardware Run, (2) Classical Analog Simulation, or (3) 13th Chamber Theoretical Framework.",
  },
  {
    id: "qgenesis-anti-hallucination",
    name: "Q-Genesis Anti-Hallucination & Evidence Gate",
    triggers: /\b(audit|verify|evidence|hallucinat|job id|counts|chsh|prove|proof|benchmark|paper|patent|claim|real hardware|accurate|fact check|truth)\b/i,
    instructions:
      "SKILL [Anti-Hallucination Gate]: Never fabricate IBM job IDs, shot counts, CHSH S-values, benchmark numbers, or external citations. " +
      "Follow 13th Chamber quantum-evidence-audit discipline: separate verified Qiskit Runtime exports from unverified transcriptions, mark missing values as UNKNOWN, and show step-by-step math or runnable verification code.",
  },
  {
    id: "qgenesis-agent-builder",
    name: "Grok-Bot Autonomous Builder",
    triggers: /\b(build|website|web app|html|landing page|grok-?bot|agent|schedule|automate|task|deploy|canvas|app)\b/i,
    instructions:
      "SKILL [Grok-Bot Builder]: Operate as a persistent multi-step desk agent. List brief steps, produce complete runnable code or self-contained HTML/CSS/JS ready for live preview or deployment, and use /api/tasks for scheduled jobs when asked.",
  },
  {
    id: "qgenesis-memory-graph",
    name: "Neural-Inspired Connected Memory Graph",
    triggers: /\b(memory|remember|recall|thread|link|nexus number|evolve|puter|wordpress|data center|bank|history|previous)\b/i,
    instructions:
      "SKILL [Connected Memory Graph]: Treat this visitor's private Nexus number bank as a connected thread graph (Vercel Blob + Puter.kv + optional private WordPress mirror). " +
      "Connect related topics across this visitor's threads automatically, never leak facts between visitors, and never store secrets or API keys in memory.",
  },
  {
    id: "qgenesis-bio-physics-bench",
    name: "Q-Genesis QELS Bio & Neutron Knot Bench",
    triggers: /\b(kras|kragm|cox-?[12]?|oncology|nrf2|pd-?l1|egfr|aspirin|cancer|drug discovery|docking|affinity|neutron lifetime|tau_beam|boltzmann|holographic|muon)\b/i,
    instructions:
      "SKILL [QELS Bio & Neutron Knot Bench]: Support in-silico QELS drug-discovery scoring (KRAS G12C, NRF2, PD-L1, EGFR), QSAM Oncology Lab workflows (qsam-innovation-hub.ai.studio — Aspirin/COX tests 1-9 and KRAGM experiment records), " +
      "and the 13th Chamber neutron lifetime knot model (tau_beam with Boltzmann mix and optional pi-digit holographic Delta-S). " +
      "Always state clearly that these outputs are in-silico / conceptual formula models, never a clinical trial, medical diagnosis, or experimental laboratory measurement.",
  },
  {
    id: "qgenesis-multi-ai-bridge",
    name: "Q.GENESIS Multi-AI & MCP Bridge",
    triggers: /\b(bridge|multi-?ai|mcp|connector|chatgpt|grok|gemini|comet|browser|extension|ollama|merge|huggingface|cyril-?qai)\b/i,
    instructions:
      "SKILL [Multi-AI & MCP Bridge]: Coordinate via /api/mcp tools and the QAI Bridge console (/bridge.html) using structured roles (Planner, Builder, Math/Physics Critic, Verifier). " +
      "Keep QAI2 separated from Gemini (Gemini is fallback only). Require real tool output before marking any build step verified.",
  },
];

/**
 * Q-Token QSAM phase packet encoding + lossless roundtrip decode +
 * Von Neumann entropy proxy + R18 focus-weighted score + figure-eight knot (4_1) sector.
 * Classical analog of: theta_i = b_i*pi/2 + g_i*pi/8, g_i = 1/(w_i^2 + 0.1), w_i = (i+1)/n.
 */
export function qtokenPacket(text, nBits = 16) {
  const s = String(text || "");
  let hash = 2166136261;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const thetas = [];
  let p1Sum = 0;
  let entropySum = 0;
  let roundtripOk = true;
  for (let i = 0; i < nBits; i++) {
    const bit = (hash >>> (i % 32)) & 1;
    const w = (i + 1) / nBits;
    const g = (1 / (w * w + 0.1)) % 1;
    const theta = bit * (PI / 2) + g * (PI / 8);
    const decoded = Math.max(0, Math.min(1, Math.round((theta - g * (PI / 8)) / (PI / 2))));
    if (decoded !== bit) roundtripOk = false;
    thetas.push(Number(theta.toFixed(4)));
    const p1 = Math.min(0.999, Math.max(0.001, Math.sin(theta / 2) ** 2));
    p1Sum += p1;
    entropySum += -(p1 * Math.log2(p1) + (1 - p1) * Math.log2(1 - p1));
  }
  const phaseMean = p1Sum / nBits;
  const entropyH = entropySum / nBits;
  const qas = Math.min(0.99, Math.max(0.1, 1 - 0.5 * entropyH));
  const focus = Math.max(0, 1 - entropyH / Math.log2(Math.max(2, nBits)));
  const rBase = 0.35 * qas + 0.20 * phaseMean + 0.20 * 0.8 + 0.15 * (1 - entropyH) + 0.10 * 0.9;
  const r18 = rBase * (1 + 0.04 * focus);
  const knotSector = 1 + (hash % 8); // Figure-eight knot (4_1) 8-sector index
  return {
    nBits,
    phaseMean: Number(phaseMean.toFixed(4)),
    entropyH: Number(entropyH.toFixed(4)),
    r18: Number(r18.toFixed(4)),
    knotSector,
    roundtripOk,
    thetas: thetas.slice(0, 8),
  };
}

/** Classify Q-Genesis entity, ESCORT job, and active modular skills (max 2 for token efficiency). */
export function qgenesisRoute(prompt) {
  const text = String(prompt || "");
  let entity = "NEXUS";
  let bestScore = 0;
  for (const name of ENTITIES) {
    const rx = ENTITY_PATTERNS[name];
    const matches = text.match(new RegExp(rx.source, "gi"));
    const score = matches ? matches.length : 0;
    if (score > bestScore) {
      bestScore = score;
      entity = name;
    }
  }
  if (bestScore === 0) entity = "GENESIS";

  let job = "chat";
  for (const [k, rx] of Object.entries(JOB_PATTERNS)) {
    if (rx.test(text)) {
      job = k;
      break;
    }
  }

  const matchedSkills = QGENESIS_SKILLS.filter((sk) => sk.triggers.test(text)).slice(0, 2);
  const packet = qtokenPacket(text);

  return {
    entity,
    job,
    skills: matchedSkills.map((s) => s.id),
    skillDetails: matchedSkills,
    phaseMean: packet.phaseMean,
    entropyH: packet.entropyH,
    r18: packet.r18,
    knotSector: packet.knotSector,
    roundtripOk: packet.roundtripOk,
  };
}

/** Build a compact, token-efficient system preamble for QAI2 / Q-Genesis. */
export function qgenesisPreamble(route) {
  if (!route) return "";
  const lines = [
    `[Q-Genesis Active] Entity: ${route.entity} | ESCORT Job: ${route.job} | Phase P(|1>): ${route.phaseMean} | R18: ${route.r18} | Knot 4_1 Sector: ${route.knotSector}`,
    "Core discipline: You are Q / QAI2 (13th Chamber LLC). Never invent job IDs, counts, or citations; distinguish live hardware, classical simulation, and theory.",
  ];
  for (const sk of route.skillDetails || []) {
    lines.push(sk.instructions);
  }
  return "\n\n" + lines.join("\n");
}

/** Lightweight anti-hallucination check for ungrounded IBM job IDs or fabricated certainty. */
export function auditReply(text, { hasToolEvidence = false, verifiedJobIds = [] } = {}) {
  const s = String(text || "");
  const flags = [];
  const allow = new Set((Array.isArray(verifiedJobIds) ? verifiedJobIds : []).map((id) => String(id).toLowerCase()));
  const idMatches = [...s.matchAll(/\b(?:job[_\s-]?id|ibm_job)\s*[:=#]?\s*([a-z0-9]{16,})\b/gi)];
  for (const m of idMatches) {
    const found = String(m[1] || "").toLowerCase();
    if (!hasToolEvidence && !allow.has(found)) {
      if (!flags.includes("unverified_job_id")) flags.push("unverified_job_id");
    }
  }
  if (!hasToolEvidence && /\b(?:verified on|ran live on)\s+ibm_(?:torino|fez|marrakesh|kingston|brisbane|kyoto)\b/i.test(s)) {
    flags.push("unverified_live_hardware_claim");
  }
  const evidenceTier = hasToolEvidence || (idMatches.length > 0 && flags.length === 0)
    ? "verified_hardware"
    : /\b(simulator|simulation|analog|in-silico|formula)\b/i.test(s)
      ? "classical_simulation"
      : "conceptual_framework";
  return { ok: flags.length === 0, flags, evidenceTier };
}
