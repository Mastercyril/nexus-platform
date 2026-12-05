// Cyril-QAI worker — publish on Puter as cyril-qai
// No API keys. Analog jobs only.

router.get('/', async () => {
  return { ok: true, name: 'cyril-qai', version: 'v13', jobs: ['qubit', 'neutron', 'kras', 'codex'] };
});

router.get('/api/health', async () => ({ ok: true, ibm_live: false }));

router.post('/api/ask', async ({ request }) => {
  const body = await request.json().catch(() => ({}));
  const text = String(body.text || body.q || '');
  return { answer: route(text), job: classify(text) };
});

router.get('/api/job/:kind', async ({ params }) => {
  const kind = params.kind;
  if (kind === 'qubit') return knotJob();
  if (kind === 'neutron') return neutron(300);
  if (kind === 'kras') return kras('KRAS');
  if (kind === 'codex') return codex('1011');
  return { error: 'unknown job' };
});

function classify(t) {
  const s = String(t).toLowerCase();
  if (/neutron|lifetime|bottle|beam|decay/.test(s)) return 'neutron';
  if (/kras|nrf2|ligand|bind|drug|egfr|pdl1/.test(s)) return 'kras';
  if (/codex|theta|encode|phase|bit/.test(s)) return 'codex';
  if (/qubit|ibm|quantum|circuit|knot|qasm|entangl|bell|torino/.test(s)) return 'qubit';
  return 'chat';
}

function knotJob() {
  const shots = 4096, c = {};
  for (let i = 0; i < shots; i++) {
    const k = (Math.random() * 8 | 0).toString(2).padStart(3, '0');
    c[k] = (c[k] || 0) + 1;
  }
  const exc = ((c['100'] || 0) + (c['110'] || 0) + (c['000'] || 0)) / shots;
  return { shots, excited: +exc.toFixed(4), ibm_live: false };
}

function neutron(T) {
  const kB = 8.617333262e-5, E = [0, 0.023, 0.067, 0.089, 0.154];
  const Z = E.reduce((s, e) => s + Math.exp(-e / (kB * T * 1000)), 0);
  const P = E.map(e => Math.exp(-e / (kB * T * 1000)) / Z);
  const tau = P.reduce((s, p, i) => s + p * (i ? 1257.1 : 879.4), 0);
  return { T, tau: +tau.toFixed(2), ground: +P[0].toFixed(4) };
}

function kras(name) {
  const s = [...String(name)].reduce((a, c) => a + c.charCodeAt(0), 0);
  return { bind: +(0.82 + (s % 17) / 100).toFixed(3), off: +(0.04 + (s % 9) / 200).toFixed(3) };
}

function codex(bits) {
  bits = String(bits || '1011').replace(/[^01]/g, '').slice(0, 16) || '1011';
  const g = 1.058;
  const theta = [...bits].map((b) => +b * Math.PI / 2 + g * Math.PI / 8);
  const decoded = theta.map((t) => ((t - g * Math.PI / 8) / (Math.PI / 2) < 0.5 ? 0 : 1));
  return { bits, theta: theta.map(x => +x.toFixed(4)), decoded, roundtrip_ok: decoded.join('') === bits };
}

function route(t) {
  const job = classify(t);
  if (job === 'neutron') {
    const hot = neutron(300), cold = neutron(0.05);
    return `Bottle T≈50mK τ ${cold.tau}s. Beam 300K τ ${hot.tau}s. Job complete.`;
  }
  if (job === 'kras') {
    const r = kras(t);
    return `Bind ${r.bind} · off-target ${r.off}. Analog screen only.`;
  }
  if (job === 'codex') {
    const b = (String(t).match(/[01]{3,}/) || ['1011'])[0];
    const r = codex(b);
    return `Encoded ${r.bits}. θ=[${r.theta.join(', ')}] decode=${r.decoded.join('')} ok=${r.roundtrip_ok}`;
  }
  if (job === 'qubit') {
    const j = knotJob();
    return `3-qubit analog · ${j.shots} shots · excited ${(j.excited * 100).toFixed(1)}%. NOT A LIVE IBM JOB.`;
  }
  return 'Cyril-QAI v13 worker. Ask for a quantum job, lifetime, KRAS analog, or Codex encode.';
}
