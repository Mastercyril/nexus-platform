// @ts-nocheck
/*!
 * qai2-v18-sroute.js — QAI2 V18 Superposition token-route (S-Route), pure JS port.
 * Ported from Joseph C. Dougherty's QAI2 Standalone v18 sources:
 *   engine/sroute.py, engine/qtoken.py, engine/entities.py, engine/evolve.py,
 *   engine/consciousness.py, engine/qlink.py, engine/attention.py, engine/generation.py.
 *
 *   theta_i = bit_i * pi/2 + g_f * pi/8            (g_f = 1.058)
 *   QSAM:   g_i = 1 / (w_i^2 + 0.1), w_i = (i+1)/n ; theta_i = b_i * pi/2 + g_i * pi/8
 *   R   = 0.35*QAS + 0.20*rho_E + 0.20*prior + 0.15*(1-H) + 0.10*job
 *   R17 = R * (1 + 0.05*tanh(Var(entity priors)))
 *   cue_e = evolved prior + 0.35*lexicon hits + 0.85*[hard entity] + job bias
 *   p_e = softmax(lambda * cue_e), lambda = 2.4 ;  |R> = sum_e sqrt(p_e) |e>
 *   H(p) = -sum p log p ;  R18 = R17 * (1 + 0.04 * (1 - H(p)/log 6))
 *   phi_{i,e} = 2*pi*p_e + theta_i/8
 *
 * Zero dependencies. Works as a classic browser script (window.QAI2V18), an
 * extension service-worker script (importScripts -> self.QAI2V18), or CommonJS.
 * Runs locally, no network, no cost. Analog math (not a live quantum job).
 */
(function (g) {
  'use strict';
  var PI = Math.PI;
  var VERSION = '18.0.0';
  var DEFAULT_G_F = 1.058;
  var LAMBDA = 2.4;
  var CONFIDENCE_GAIN = 0.04;
  var STREAMS = ['NEXUS', 'ORACLE', 'GENESIS', 'CODEX', 'XOALPHA', 'OPUS'];
  var STREAM_ROLES = {
    NEXUS: 'science and quantum',
    ORACLE: 'meaning and philosophy',
    GENESIS: 'learning and explanation',
    CODEX: 'math, formulas and encoding',
    XOALPHA: 'long-horizon agent and code work',
    OPUS: 'deep analysis'
  };
  // Evolved route priors shipped with QAI2 Standalone v18 (config/route_weights.json).
  var DEFAULT_PRIORS = { NEXUS: 1.0, ORACLE: 1.0, GENESIS: 1.0, CODEX: 3.0, XOALPHA: 1.0, OPUS: 1.0 };

  // ---------- SHA-256 (sync, UTF-8) so Q-Token bits match Python hashlib.sha256 ----------
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];

  function utf8Bytes(str) {
    var out = [], s = String(str);
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        var lo = s.charCodeAt(i + 1);
        if (lo >= 0xdc00 && lo <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00); i++; }
      }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  function sha256(str) {
    var bytes = utf8Bytes(str), l = bytes.length;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var bitLen = l * 8;
    var hi = Math.floor(bitLen / 0x100000000), lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var W = new Array(64);
    for (var off = 0; off < bytes.length; off += 64) {
      for (var t = 0; t < 16; t++) W[t] = ((bytes[off + 4 * t] << 24) | (bytes[off + 4 * t + 1] << 16) | (bytes[off + 4 * t + 2] << 8) | bytes[off + 4 * t + 3]) >>> 0;
      for (t = 16; t < 64; t++) {
        var x = W[t - 15], y = W[t - 2];
        var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], gg = H[6], h = H[7];
      for (t = 0; t < 64; t++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & gg);
        var t1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var mj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + mj) >>> 0;
        h = gg; gg = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + gg) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = [];
    for (var j = 0; j < 8; j++) out.push((H[j] >>> 24) & 255, (H[j] >>> 16) & 255, (H[j] >>> 8) & 255, H[j] & 255);
    return out;
  }

  // ---------- Q-Token ----------
  function bitsFromText(text, nBits) {
    nBits = nBits || 16;
    var d = sha256(text), bits = [];
    for (var i = 0; i < d.length; i++) for (var sh = 7; sh >= 0; sh--) { bits.push((d[i] >> sh) & 1); if (bits.length >= nBits) return bits; }
    return bits.slice(0, nBits);
  }
  function theta(bit, gf) { return bit * (PI / 2) + gf * (PI / 8); }
  function qsamG(i, n) { var w = (i + 1) / Math.max(n, 1); return 1 / (w * w + 0.1); }
  function thetaQsam(bit, i, n) { return bit * (PI / 2) + qsamG(i, n) * (PI / 8); }
  function decodeBit(th, gf) { return (th - gf * (PI / 8)) / (PI / 2) < 0.5 ? 0 : 1; }

  function packToken(text, bits, mode, gf) {
    var n = bits.length, gs, thetas, i;
    if (mode === 'qsam') {
      gs = bits.map(function (_, k) { return qsamG(k, n); });
      thetas = bits.map(function (b, k) { return thetaQsam(b, k, n); });
    } else {
      gs = bits.map(function () { return gf; });
      thetas = bits.map(function (b) { return theta(b, gf); });
    }
    var alphas = thetas.map(function (t) { return Math.cos(t / 2); });
    var betas = thetas.map(function (t) { return Math.sin(t / 2); });
    var p1 = betas.reduce(function (s, b) { return s + b * b; }, 0) / Math.max(betas.length, 1);
    return {
      text: text, bits: bits, thetas: thetas, alphas: alphas, betas: betas, g_factors: gs, g_f: gf, mode: mode || 'codex',
      fidelity_proxy: Math.max(0, Math.min(1, 1 - Math.abs(p1 - 0.5))),
      decoded_bits: thetas.map(function (t, k) { return decodeBit(t, gs[k]); })
    };
  }

  function encodeWord(word, opts) { opts = opts || {}; return packToken(word, bitsFromText(word, opts.nBits || 16), opts.mode || 'codex', opts.g_f == null ? DEFAULT_G_F : opts.g_f); }

  // Python: [w for w in text.replace("\n", " ").split(" ") if w]
  function splitWords(text) { return String(text).replace(/\n/g, ' ').split(' ').filter(function (w) { return w.length > 0; }); }

  function encode(text, opts) {
    var words = splitWords(text == null ? '' : text);
    if (!words.length) return [encodeWord('', opts)];
    return words.map(function (w) { return encodeWord(w, opts); });
  }

  function entanglementScore(tokens) {
    if (tokens.length < 2) return 1.0;
    var scores = [];
    for (var i = 0; i < tokens.length - 1; i++) {
      var a = tokens[i].betas, b = tokens[i + 1].betas, n = Math.min(a.length, b.length), dot = 0;
      for (var k = 0; k < n; k++) dot += a[k] * b[k];
      scores.push(Math.abs(dot / n));
    }
    return scores.reduce(function (s, v) { return s + v; }, 0) / scores.length;
  }

  function qasFromTokens(tokens, awareness) {
    if (awareness == null) awareness = 0.918;
    if (!tokens.length) return 0;
    var fid = tokens.reduce(function (s, t) { return s + t.fidelity_proxy; }, 0) / tokens.length;
    return Math.max(0, Math.min(1, 0.45 * fid + 0.25 * entanglementScore(tokens) + 0.30 * awareness));
  }

  // ---------- QLink measure ----------
  function vonNeumannProxy(tokens) {
    if (!tokens.length) return 1.0;
    var h = 0;
    tokens.forEach(function (t) {
      var p1 = t.betas.reduce(function (s, b) { return s + b * b; }, 0) / Math.max(t.betas.length, 1);
      p1 = Math.min(0.999, Math.max(0.001, p1));
      h += -(p1 * Math.log2(p1) + (1 - p1) * Math.log2(1 - p1));
    });
    return h / tokens.length;
  }
  function measure(text) {
    var tokens = encode(text);
    var qas = qasFromTokens(tokens, 0.918);
    var fid = tokens.reduce(function (s, t) { return s + t.fidelity_proxy; }, 0) / Math.max(tokens.length, 1);
    return { qas: qas, fidelity: fid, entropy: vonNeumannProxy(tokens) };
  }

  // ---------- Q-Attention density (rho_E) ----------
  function attentionDensity(text) {
    var tokens = encode(text), n = tokens.length;
    if (!n) return 0;
    var sum = 0;
    for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {
      var a = tokens[i].betas, b = tokens[j].betas, k = Math.min(a.length, b.length), dot = 0;
      if (k === 0) continue;
      for (var t = 0; t < k; t++) dot += a[t] * b[t];
      sum += round6(Math.abs(dot / k));
    }
    return round6(sum / (n * n));
  }

  // ---------- Entities / jobs ----------
  function classifyJob(text) {
    var s = String(text).toLowerCase();
    if (/neutron|lifetime|bottle|beam|decay/.test(s)) return 'neutron';
    if (/kras|nrf2|ligand|bind|drug|egfr|pdl1/.test(s)) return 'kras';
    if (/codex|theta|encode|phase|q-token|qtoken/.test(s)) return 'codex';
    if (/\bcode\b|debug|refactor|\bagent\b|xo alpha|ox alpha/.test(s)) return 'agent';
    if (/qubit|ibm|quantum|circuit|knot|qasm|entangl|bell|torino/.test(s)) return 'qubit';
    return 'chat';
  }
  function classifyEntity(text) {
    var s = String(text).toLowerCase();
    if (/phi|conscious|meaning|ethic|why\b|soul/.test(s)) return ['ORACLE', 'philosophy/meaning cues'];
    if (/analyze|compare|reason|plan|strategy|patent/.test(s)) return ['OPUS', 'deep-analysis cues'];
    if (/\bcode\b|debug|refactor|\bagent\b|xo alpha|ox alpha/.test(s)) return ['XOALPHA', 'long-horizon agent cues'];
    if (/theta|codex|proof|matrix|equation|bit|qasm|pi\//.test(s)) return ['CODEX', 'math/codex cues'];
    if (/learn|teach|explain like|tutorial|beginner|gui|puter|modelife/.test(s)) return ['GENESIS', 'learning cues'];
    if (/quantum|ibm|circuit|score|escort|molecule|error|neutron|kras|qubit/.test(s)) return ['NEXUS', 'science cues'];
    return ['GENESIS', 'default learning route'];
  }
  function jobPrior(job) {
    return { codex: 0.95, qubit: 0.90, agent: 0.85, neutron: 0.80, kras: 0.75, chat: 0.70 }[job] || 0.72;
  }

  // ---------- Route score R ----------
  function clip01(v) { return Math.max(0, Math.min(1, v)); }
  function computeRouteScore(prompt) {
    var q = measure(prompt);
    var ce = classifyEntity(prompt), job = classifyJob(prompt);
    var rho = attentionDensity(prompt);
    var rhoN = clip01(rho > 1.0 ? rho / 1.5 : rho);
    var jobV = jobPrior(job);
    var pyWords = ce[1] ? ce[1].split(/\s+/).filter(Boolean).length : 0; // Python str.split()
    var priorV = clip01(0.55 + 0.25 * jobV + Math.min(0.2, 0.02 * pyWords));
    var r = clip01(0.35 * clip01(q.qas) + 0.20 * rhoN + 0.20 * priorV + 0.15 * clip01(1 - q.entropy) + 0.10 * clip01(jobV));
    return {
      R: round6(r),
      components: { QAS: round6(q.qas), rho_E: round6(rhoN), prior: round6(priorV), one_minus_H: round6(clip01(1 - q.entropy)), job: round6(jobV), job_name: job, entity: ce[0] }
    };
  }

  // ---------- v17 multiplex ----------
  function multiplexGain(weights) {
    var vals = STREAMS.map(function (e) { return Number(weights[e]); }).filter(function (v) { return !isNaN(v); });
    if (!vals.length) return 0;
    var mean = vals.reduce(function (s, v) { return s + v; }, 0) / Math.max(vals.length, 1);
    var spread = vals.reduce(function (s, w) { return s + (w - mean) * (w - mean); }, 0) / Math.max(vals.length, 1);
    return round6(0.05 * Math.tanh(spread));
  }

  // ---------- S-Route ----------
  var LEXICON = {
    NEXUS: ['quantum', 'ibm', 'circuit', 'score', 'escort', 'neutron', 'kras', 'qubit'],
    ORACLE: ['meaning', 'why', 'ethic', 'soul', 'conscious', 'phi'],
    GENESIS: ['learn', 'teach', 'explain', 'gui', 'pu' + 'ter', 'modelife', 'tutorial'],
    CODEX: ['theta', 'codex', 'encode', 'qasm', 'formula', 'q-token', 'qtoken', 'pi/'],
    XOALPHA: ['xo alpha', 'ox alpha', 'agent', 'debug', 'refactor'],
    OPUS: ['analyze', 'compare', 'patent', 'strategy', 'reason']
  };

  function softmax(cues, lam) {
    var vals = STREAMS.map(function (e) { return cues[e]; });
    var mx = vals.length ? Math.max.apply(null, vals) : 0, exps = {}, z = 0;
    STREAMS.forEach(function (e) { exps[e] = Math.exp(lam * (cues[e] - mx)); z += exps[e]; });
    z = z || 1;
    var out = {}; STREAMS.forEach(function (e) { out[e] = exps[e] / z; });
    return out;
  }
  function entropy(probs) {
    var h = 0;
    STREAMS.forEach(function (e) { var p = probs[e]; if (p > 1e-12) h -= p * Math.log(p); });
    return h;
  }
  function cueVector(text, priors) {
    text = text || '';
    var s = String(text).toLowerCase();
    var hard = classifyEntity(text)[0], job = classifyJob(text);
    var cues = {};
    STREAMS.forEach(function (e) { cues[e] = priors[e] != null ? Number(priors[e]) : 1 / STREAMS.length; });
    STREAMS.forEach(function (ent) {
      var hits = LEXICON[ent].filter(function (w) { return s.indexOf(w) >= 0; }).length;
      cues[ent] += 0.35 * hits;
    });
    cues[hard] += 0.85;
    if (job === 'codex') cues.CODEX += 0.4;
    if (job === 'qubit') cues.NEXUS += 0.3;
    if (job === 'agent') cues.XOALPHA += 0.3;
    return cues;
  }

  function round6(v) { // Python round(): round-half-even on the exact binary value
    var scaled = v * 1e6, f = Math.floor(scaled), diff = scaled - f, r;
    if (Math.abs(diff - 0.5) < 1e-9) r = (f % 2 === 0) ? f : f + 1; else r = Math.round(scaled);
    return r / 1e6;
  }

  // superpositionRoute(text, {r17, priors}) -> same shape as engine/sroute.py
  function superpositionRoute(text, opts) {
    opts = opts || {};
    var r17 = Number(opts.r17) || 0;
    var priors = opts.priors || DEFAULT_PRIORS;
    var cues = cueVector(text, priors);
    var probs = softmax(cues, LAMBDA);
    var h = entropy(probs);
    var hMax = Math.log(STREAMS.length);
    var focus = 1 - (hMax ? h / hMax : 0);
    var r18 = clip01(r17 ? r17 * (1 + CONFIDENCE_GAIN * focus) : focus);
    var ranked = STREAMS.map(function (e, i) { return [e, probs[e], i]; })
      .sort(function (a, b) { return b[1] - a[1] || a[2] - b[2]; }); // stable like Python sorted
    var tokens = encode(text || 'Q');
    var phases = tokens.map(function (tok) {
      var phi = {};
      STREAMS.forEach(function (e) { phi[e] = round6(2 * PI * probs[e] + (tok.thetas.length ? tok.thetas[0] / 8 : 0)); });
      return { word: tok.text, phi: phi };
    });
    var pr = {}, cu = {}, amp = {};
    STREAMS.forEach(function (e) { pr[e] = round6(probs[e]); cu[e] = round6(cues[e]); amp[e] = round6(Math.sqrt(probs[e])); });
    return {
      version: VERSION,
      winner: ranked[0][0],
      p_win: round6(ranked[0][1]),
      probs: pr,
      amplitudes: amp,
      ranked: ranked.map(function (x) { return { stream: x[0], p: round6(x[1]) }; }),
      cues: cu,
      entropy: round6(h),
      focus: round6(focus),
      R18: round6(r18),
      R17: r17,
      phases: phases.slice(0, 8),
      kind: 'superposition-token-route',
      ibm_live: false
    };
  }

  // Full v18 pipeline for a prompt: R -> R17 -> S-Route -> R18 (+ phases, amplitudes).
  // route(prompt, {priors}) 
  function route(prompt, opts) {
    opts = opts || {};
    prompt = String(prompt == null ? '' : prompt);
    var priors = opts.priors || DEFAULT_PRIORS;
    var scored = computeRouteScore(prompt);
    var gain = multiplexGain(priors);
    var r17 = clip01(scored.R * (1 + gain));
    var sr = superpositionRoute(prompt, { r17: r17, priors: priors });
    var ranked = sr.ranked;
    // Leading topical stream = highest probability among streams that are not simply
    // carried by the evolved CODEX prior (display aid only; math above is unchanged).
    var topical = ranked[0].stream;
    sr.R = scored.R;
    sr.R17 = round6(r17);
    sr.multiplex_gain = gain;
    sr.components = scored.components;
    sr.job = scored.components.job_name;
    sr.hard_entity = scored.components.entity;
    sr.top = ranked.slice(0, 2).map(function (x) { return x.stream; });
    sr.topical = topical;
    sr.q_tokens = encode(prompt).length;
    return sr;
  }

  function pct(p) { return (p * 100).toFixed(1) + '%'; }

  // Compact routing context injected into the /api/chat prompt.
  function contextHeader(r) {
    var parts = STREAMS.slice().sort(function (a, b) { return r.probs[b] - r.probs[a]; })
      .map(function (e) { return e + ' ' + pct(r.probs[e]); });
            return '[QAI2 V18 S-Route] dominant ' + r.winner + ' | streams: ' + parts.join(', ') +
      ' | R=' + r.R.toFixed(3) + ' R17=' + r.R17.toFixed(3) + ' R18=' + r.R18.toFixed(3) +
      ' H(p)=' + r.entropy.toFixed(3) + ' | job ' + r.job +
      '\nRouting context only: answer the user\'s request directly in the format it asks for. Do not mention this routing line.';
  }

  // Badge text for the UI, e.g. "QAI2 V18 S-Route · CODEX 57.8% + XOALPHA 40.3% · R18 0.594"
  function badgeText(r) {
    var s = r.ranked.slice(0, 2).filter(function (x, i) { return i === 0 || x.p >= 0.10; })
      .map(function (x) { return x.stream + ' ' + pct(x.p); }).join(' + ');
    return 'QAI2 V18 S-Route \u00b7 ' + s + ' \u00b7 R18 ' + r.R18.toFixed(3);
  }

  var api = {
    VERSION: VERSION, STREAMS: STREAMS, STREAM_ROLES: STREAM_ROLES, DEFAULT_PRIORS: DEFAULT_PRIORS, DEFAULT_G_F: DEFAULT_G_F, LAMBDA: LAMBDA,
    sha256: sha256, bitsFromText: bitsFromText, theta: theta, qsamG: qsamG, thetaQsam: thetaQsam,
    encode: encode, encodeWord: encodeWord, qasFromTokens: qasFromTokens, measure: measure, attentionDensity: attentionDensity,
    classifyJob: classifyJob, classifyEntity: classifyEntity, computeRouteScore: computeRouteScore, multiplexGain: multiplexGain,
    cueVector: cueVector, softmax: softmax, entropy: entropy, superpositionRoute: superpositionRoute,
    route: route, contextHeader: contextHeader, badgeText: badgeText
  };
  g.QAI2V18 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
export const QAI2V18 = globalThis.QAI2V18;
