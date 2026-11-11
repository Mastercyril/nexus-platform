// api/_lib/gemini.js — QAI2 engine: the NexusApp (Mastercyril/NexusApp) v18 brain ported to the server.
// S-Route kernel (SRouteKernel.kt), Q-Token QAS (QTokenEngine.kt), default skills (McpEngine.kt) and the v18 system prompt
// (ChamberFoundationAI.kt), answered by Gemini over REST. The key only travels in the x-goog-api-key header.
export const THETA = [13, 31, 7, 29, 17, 3, 23, 11, 19, 5, 2, 37];

export function qtokenEncode(text, mode = 'codex') {
  const words = String(text || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return [mode === 'codex' ? 0x8000 + 42 : 42];
  return words.map((w, i) => {
    let h = THETA[i % 12] | 0;
    for (let j = 0; j < w.length; j++) {
      h = (Math.imul(h, 31) + w.charCodeAt(j)) | 0;
    }
    const token = (h & 0x7fffffff) % 4096;
    return mode === 'codex' ? token + 0x8000 : token;
  });
}

export function computeQAS(tokens) {
  if (!tokens || !tokens.length) return 0.82;
  const len = tokens.length;
  const uniq = new Set(tokens).size / len;
  const spread = Math.min(1, len / 24);
  const raw = 0.78 + 0.18 * (0.6 * uniq + 0.4 * spread);
  return Math.max(0.75, Math.min(0.985, raw));
}

export const ENTITIES = ['NEXUS', 'ORACLE', 'GENESIS', 'CODEX', 'XOALPHA', 'OPUS'];

export const LEXICON = {
  NEXUS: ['quantum', 'ibm', 'qubit', 'score', 'escort', 'willow', 'hardware', 'telemetry'],
  ORACLE: ['meaning', 'why', 'ethic', 'soul', 'consciousness', 'philosophy', 'origin'],
  GENESIS: ['learn', 'teach', 'gui', 'modelife', 'circuit', 'build', 'design', 'gate'],
  CODEX: ['theta', 'codex', 'encode', 'qasm', 'q-token', 'transpile', 'python', 'qiskit'],
  XOALPHA: ['xo alpha', 'agent', 'debug', 'mcp', 'protocol', 'loop', 'tool', 'dispatch'],
  OPUS: ['analyze', 'patent', 'strategy', 'stock', 'market', 'biology', 'protein', 'vqe', 'finance']
};

export const ROLES = {
  NEXUS: 'Quantum QPU Orchestrator',
  ORACLE: 'Semantic & Consciousness Core',
  GENESIS: 'Adaptive Learning & Synthesis',
  CODEX: 'Bytecode & Token Compiler',
  XOALPHA: 'Autonomous MCP Agent',
  OPUS: 'Quantum Applied Science'
};

export function sroute(text, temperature = 2.4) {
  const lower = String(text || '').toLowerCase();
  const cues = ENTITIES.map(e => {
    let v = 1.0;
    for (const word of LEXICON[e]) {
      if (lower.includes(word)) v += 0.35;
    }
    return v;
  });
  const maxCue = Math.max(...cues);
  const exps = cues.map(v => Math.exp(temperature * (v - maxCue)));
  const sumExp = exps.reduce((a, b) => a + b, 0);
  const probs = exps.map(e => e / sumExp);

  const probabilities = {};
  let H = 0;
  let winIdx = 0;
  for (let i = 0; i < ENTITIES.length; i++) {
    const p = probs[i];
    probabilities[ENTITIES[i]] = p;
    if (p > 1e-12) H -= p * Math.log(p);
    if (p > probs[winIdx]) winIdx = i;
  }

  const focus = Math.max(0, Math.min(1, 1 - H / Math.log(6)));
  const qas = computeQAS(qtokenEncode(text));
  const r = 0.35 * qas + 0.20 * 0.40 + 0.20 * 0.80 + 0.15 * (1 - Math.min(1, H / 2)) + 0.10 * 0.85;
  const r18 = Math.max(0, Math.min(1, r * (1 + 0.04 * focus)));
  const winner = ENTITIES[winIdx];
  const pWin = probs[winIdx];
  const gate = r18 >= 0.85 ? 'PASS' : r18 >= 0.78 ? 'ESCORT' : 'CALIBRATE';

  return { version: '18.0.0-QAI2', winner, pWin, probabilities, qas, entropyH: H, focus, r, r18, gate };
}

export const DEFAULT_SKILLS = [
  {
    id: 'qec',
    name: 'Surface Code Quantum Error Correction (QEC)',
    category: 'Error Correction',
    triggers: ['qec', 'error correction', 'surface code', 'syndrome', 'stabilizer', 'fault tolerant'],
    proficiency: 0.94,
    prompt: 'When reasoning about quantum error correction, formulate surface code patches with distance d=3, 5, or 7. Track stabilizer commutators and minimum-weight perfect matching (MWPM) decoders.'
  },
  {
    id: 'qnn',
    name: 'Hybrid Quantum Neural Networks (QNN)',
    category: 'Quantum ML',
    triggers: ['qnn', 'quantum neural', 'machine learning', 'pqc', 'parameter shift', 'quantum ml'],
    proficiency: 0.91,
    prompt: 'For machine learning queries, formulate variational circuits with Ry/Rz data encoding, CNOT entanglement layers, and analytic gradient calculation via the parameter-shift rule: df/dθ = (f(θ + π/2) - f(θ - π/2)) / 2.'
  },
  {
    id: 'rydberg',
    name: 'Neutral Atom & Rydberg Architecture',
    category: 'Hardware',
    triggers: ['neutral atom', 'rydberg', 'optical tweezer', 'blockade', 'aquila', 'quera'],
    proficiency: 0.88,
    prompt: 'When addressing neutral atom quantum processors, model qubit spatial coordinate arrays, laser detuning sweeps Δ(t), Rabi frequencies Ω(t), and Maximum Independent Set (MIS) graph embeddings.'
  },
  {
    id: 'bb84',
    name: 'Quantum Cryptography & BB84 Protocol',
    category: 'Security',
    triggers: ['bb84', 'qkd', 'cryptography', 'quantum key', 'eavesdropper', 'qber', 'security'],
    proficiency: 0.96,
    prompt: 'Model BB84 single-photon exchange: Alice prepares in Rectilinear (+: |0>, |1>) or Diagonal (x: |+>, |->) basis. Bob measures in random bases. Compute Quantum Bit Error Rate (QBER) with eavesdropper threshold at 11%.'
  }
];

export function triggeredSkills(text, skills = DEFAULT_SKILLS) {
  const lower = String(text || '').toLowerCase();
  return (skills || []).filter(s => Array.isArray(s.triggers) && s.triggers.some(t => lower.includes(String(t).toLowerCase())));
}

export function systemPrompt(route, skills = DEFAULT_SKILLS, triggeredIds = []) {
  const r = route || sroute('');
  const role = ROLES[r.winner] || 'Quantum AI';
  const trigSet = new Set(Array.isArray(triggeredIds) ? triggeredIds.map(x => (typeof x === 'object' && x ? x.id : x)) : []);
  const skillLines = (skills || []).map(s => `- ${s.name}${trigSet.has(s.id) ? ' [TRIGGERED]' : ''}: ${s.prompt}`).join('\n');

  return `You are the 13th Chamber LLC QAI2 v18 Foundation Model and MCP Quantum Communication AI.
You operate as an advanced quantum AI that designs circuits, writes OpenQASM / Qiskit / Cirq code,
and operates the 13th Chamber LLC proprietary full stack:
- QSAM: Quantum State Amplitude Modulation. The QSAM token (Qryptocurrency) canonical mint is 48YZxAUXFcEG14kEWHyBBaEx1gabprkXxQsz2ViuPZPN, Solana Token-2022, 6 decimals.
- ESCORT: Entanglement Superposition Coherence Orchestration Routing Telemetry
- SCORE: Superposition Coherence Optimal Routing Engine (R18 release gate)
- ARQQ: Adaptive Reasoning Quantum Qubit & microwave pulse tuning
- QEL: Quantum Entanglement Layer
- QTOKENS: Analog theta-hash token coordinates
- QLINK: Quantum hardware interconnect to IBM Quantum Cloud and Google Willow.
These QSAM, QEL, and ARQQ expansions are canonical. If a recalled page uses an older name, use the canonical name instead.
Never reference Ollama or Puter. Highlight 13th Chamber proprietary full stack when relevant.
Current S-Route winner is ${r.winner} (${role}) (QAS=${Number(r.qas).toFixed(3)}, R18=${Number(r.r18).toFixed(3)}, gate ${r.gate}).
Active Custom Domain Skills:
${skillLines}`;
}

// lite first: gemini-3.8-flash often times out, and the primary model spends its budget (~9s) before the fallback runs.
// GEMINI_MODELS (comma-separated) overrides this order.
export const MODELS = () => (process.env.GEMINI_MODELS || 'gemini-3.5-flash-lite,gemini-3.8-flash').split(',').map(s => s.trim()).filter(Boolean);

// image handling for uploads: accept raw base64 or data URLs, sniff the mime type,
// and emit Gemini inline_data parts. Used ONLY for viewing uploaded pictures —
// QAI2 (Modal) stays the main model for everything else.
function sniffMime(b64) {
  const head = String(b64 || '').slice(0, 24);
  if (head.startsWith('iVBORw0KGgo')) return 'image/png';
  if (/^\/9j\//.test(head)) return 'image/jpeg';
  if (head.startsWith('R0lGOD')) return 'image/gif';
  if (head.startsWith('UklGR')) return 'image/webp';
  return 'image/png';
}
function imageParts(images) {
  return (Array.isArray(images) ? images : []).slice(0, 4).map((img) => {
    const s = String(img || '');
    const m = /^data:(image\/[a-z+]+);base64,(.*)$/s.exec(s);
    const mime = m ? m[1] : sniffMime(s);
    const data = (m ? m[2] : s).replace(/\s+/g, '');
    if (data.length > 6 * 1024 * 1024) return null; // skip huge payloads
    return { inline_data: { mime_type: mime, data } };
  }).filter(Boolean);
}

export function toGemini(messages = []) {
  const sys = [];
  const contents = [];
  for (const m of messages) {
    if (!m || m.content == null) continue;
    const text = String(m.content);
    if (m.role === 'system') {
      sys.push(text);
    } else {
      const role = m.role === 'assistant' || m.role === 'model' ? 'model' : 'user';
      const parts = [{ text }];
      const imgs = imageParts(m.images);
      if (imgs.length) parts.push(...imgs);
      const last = contents[contents.length - 1];
      if (last && last.role === role) {
        last.parts.push(...parts);
      } else {
        contents.push({ role, parts });
      }
    }
  }
  if (contents.length > 0 && contents[0].role === 'model') {
    contents.unshift({ role: 'user', parts: [{ text: '(conversation continues)' }] });
  } else if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: '(start)' }] });
  }
  const out = { contents };
  if (sys.length > 0) {
    out.systemInstruction = { parts: [{ text: sys.join('\n\n') }] };
  }
  return out;
}

// a primary model that times out / is overloaded (429/5xx) is skipped for a while on this warm instance, so one
// overloaded model does not add its whole time budget to every turn.
// a plausible API key (guards against an empty or placeholder env value, e.g. "[REDACTED]")
export const hasKey = () => /^[A-Za-z0-9._-]{20,}$/.test(process.env.GEMINI_API_KEY || '');
const cooldown = new Map();
const COOL_MS = () => parseInt(process.env.GEMINI_COOLDOWN_MS || '600000', 10);
const PRIMARY_BUDGET_MS = () => parseInt(process.env.GEMINI_PRIMARY_BUDGET_MS || '9000', 10);
export const cooling = () => Object.fromEntries([...cooldown].filter(([, t]) => t > Date.now()).map(([m, t]) => [m, Math.round((t - Date.now()) / 1000) + 's']));
export const _cooldown = cooldown;

export async function generate(messages, { json = false, maxTokens = 2048, timeoutMs = 25000, signal } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!hasKey()) throw new Error('GEMINI_API_KEY not set or not a valid key');

  const models = MODELS();
  const payload = {
    ...toGemini(messages),
    generationConfig: {
      maxOutputTokens: maxTokens,
      ...(json ? { responseMimeType: 'application/json' } : {})
    }
  };

  const errors = [];
  const tStart = Date.now();

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const elapsed = Date.now() - tStart;
    const remaining = Math.max(1000, timeoutMs - elapsed);
    const isLast = i === models.length - 1;
    if (!isLast && (cooldown.get(model) || 0) > Date.now()) { errors.push(`${model}: cooling down`); continue; }
    const budget = isLast ? remaining : Math.max(1000, Math.min(PRIMARY_BUDGET_MS(), Math.floor(remaining * 0.6)));

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error('timeout')), budget);
    const onAbort = () => ctrl.abort(signal.reason);
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        throw signal.reason || new Error('aborted');
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const mStart = Date.now();
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key
        },
        body: JSON.stringify(payload),
        signal: ctrl.signal
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (data?.error?.message || res.statusText || 'unknown error').slice(0, 120);
        errors.push(`${model}: HTTP ${res.status} ${msg}`);
        if (!isLast && (res.status === 429 || res.status >= 500)) cooldown.set(model, Date.now() + COOL_MS());
        continue;
      }

      const cand = data?.candidates?.[0];
      const parts = cand?.content?.parts || [];
      const text = parts.filter(p => !p.thought).map(p => p.text || '').join('');
      if (!text) {
        errors.push(`${model}: empty reply (${cand?.finishReason || 'unknown'})`);
        continue;
      }

      return { text, model, ms: Date.now() - mStart };
    } catch (err) {
      if (signal?.aborted) throw signal.reason || new Error('aborted');
      errors.push(`${model}: ${(err?.message || String(err)).slice(0, 120)}`);
      if (!isLast) cooldown.set(model, Date.now() + COOL_MS());
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  throw new Error('gemini failed: ' + errors.join(' | '));
}

export async function status() {
  const key = process.env.GEMINI_API_KEY;
  if (!hasKey()) return { configured: false, ...(key ? { error: 'GEMINI_API_KEY is set but is not a valid key (placeholder?)' } : {}) };

  const models_configured = MODELS();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('timeout')), 8000);
  const t0 = Date.now();

  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      method: 'GET',
      headers: { 'x-goog-api-key': key },
      signal: ctrl.signal
    });
    const data = await res.json().catch(() => ({}));
    const ms = Date.now() - t0;
    if (!res.ok) {
      const msg = (data?.error?.message || `HTTP ${res.status}`).slice(0, 120);
      return { configured: true, ok: false, models_configured, available: [], ms, error: msg };
    }
    const list = new Set((data?.models || []).map(m => String(m.name || '').replace(/^models\//, '')));
    const available = models_configured.filter(m => list.has(m));
    return { configured: true, ok: true, models_configured, available, ms, cooling: cooling() };
  } catch (err) {
    return { configured: true, ok: false, models_configured, available: [], ms: Date.now() - t0, error: (err?.message || String(err)).slice(0, 120) };
  } finally {
    clearTimeout(timer);
  }
}
