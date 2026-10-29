#!/usr/bin/env node
/**
 * Nexus foundation compare harness
 * Hits QAI2 (Modal / Ollama-compatible) and optionally OpenAI.
 *
 * Usage:
 *   node scripts/compare.mjs "Explain SCORE gate in one paragraph"
 *   OPENAI_API_KEY=sk-... node scripts/compare.mjs "hello"
 *
 * Env:
 *   QAI2_BASE   default Modal URL
 *   QAI2_MODEL  default josephdougherty483/qai2
 *   OPENAI_API_KEY  optional
 *   OPENAI_MODEL    default gpt-4o-mini
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const reportsDir = path.join(root, 'reports');
fs.mkdirSync(reportsDir, { recursive: true });

const prompt = process.argv.slice(2).join(' ').trim() || 'Say hello in one short sentence and name yourself.';
const QAI2_BASE = (process.env.QAI2_BASE || 'https://mastercyril--qai-service-ollamamultiserver-serve.modal.run').replace(/\/$/, '');
const QAI2_MODEL = process.env.QAI2_MODEL || 'josephdougherty483/qai2';
const OPENAI_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

async function timed(label, fn) {
  const t0 = Date.now();
  try {
    const text = await fn();
    return { label, ok: true, ms: Date.now() - t0, text };
  } catch (e) {
    return { label, ok: false, ms: Date.now() - t0, text: String(e.message || e) };
  }
}

async function qai2Ollama(messages) {
  const r = await fetch(`${QAI2_BASE}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: QAI2_MODEL, stream: false, messages }),
  });
  if (!r.ok) throw new Error(`ollama /api/chat ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return j.message?.content || j.response || JSON.stringify(j);
}

async function qai2OpenAICompat(messages) {
  const r = await fetch(`${QAI2_BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: QAI2_MODEL, messages }),
  });
  if (!r.ok) throw new Error(`v1/chat/completions ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return j.choices?.[0]?.message?.content || JSON.stringify(j);
}

async function openaiChat(messages) {
  if (!OPENAI_KEY) throw new Error('OPENAI_API_KEY not set');
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${OPENAI_KEY}`,
    },
    body: JSON.stringify({ model: OPENAI_MODEL, messages }),
  });
  if (!r.ok) throw new Error(`openai ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return j.choices?.[0]?.message?.content || '';
}

async function probeQai2() {
  const paths = ['/api/tags', '/api/chat', '/v1/chat/completions', '/'];
  const out = [];
  for (const p of paths) {
    const t0 = Date.now();
    try {
      let r;
      if (p === '/api/chat') {
        r = await fetch(`${QAI2_BASE}${p}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: QAI2_MODEL, stream: false, messages: [{ role: 'user', content: 'ping' }] }),
          signal: AbortSignal.timeout(60000),
        });
      } else if (p === '/v1/chat/completions') {
        r = await fetch(`${QAI2_BASE}${p}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: QAI2_MODEL, messages: [{ role: 'user', content: 'ping' }] }),
          signal: AbortSignal.timeout(60000),
        });
      } else {
        r = await fetch(`${QAI2_BASE}${p}`, { signal: AbortSignal.timeout(15000) });
      }
      out.push({ path: p, status: r.status, ms: Date.now() - t0, ok: r.ok });
    } catch (e) {
      out.push({ path: p, status: 0, ms: Date.now() - t0, ok: false, error: String(e.message || e) });
    }
  }
  return out;
}

const messages = [
  { role: 'system', content: 'You are QAI2 / a helpful assistant for 13th Chamber Nexus. Be concise.' },
  { role: 'user', content: prompt },
];

console.log('Probing QAI2 at', QAI2_BASE);
const probe = await probeQai2();
console.table(probe);

const results = [];
results.push(await timed('qai2:/api/chat', () => qai2Ollama(messages)));
// Prefer whichever probe succeeded; still attempt compat path for the report
results.push(await timed('qai2:/v1/chat/completions', () => qai2OpenAICompat(messages)));
if (OPENAI_KEY) {
  results.push(await timed('openai:' + OPENAI_MODEL, () => openaiChat(messages)));
} else {
  results.push({ label: 'openai', ok: false, ms: 0, text: 'skipped — set OPENAI_API_KEY' });
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const report = {
  at: new Date().toISOString(),
  prompt,
  qai2: { base: QAI2_BASE, model: QAI2_MODEL },
  openai: { model: OPENAI_MODEL, keyPresent: Boolean(OPENAI_KEY) },
  probe,
  results,
  honesty: 'QAI2 runs on rented Modal GPUs — not an on-prem datacenter.',
};

const jsonPath = path.join(reportsDir, `compare-${stamp}.json`);
const mdPath = path.join(reportsDir, `compare-${stamp}.md`);
fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
const md = [
  `# Compare ${stamp}`,
  '',
  `Prompt: ${prompt}`,
  '',
  '## Probe',
  ...probe.map((p) => `- \`${p.path}\` → ${p.ok ? 'OK' : 'FAIL'} ${p.status} (${p.ms} ms)${p.error ? ' ' + p.error : ''}`),
  '',
  '## Results',
  ...results.map((r) => `### ${r.label} — ${r.ok ? 'OK' : 'FAIL'} (${r.ms} ms)\n\n${r.text}\n`),
].join('\n');
fs.writeFileSync(mdPath, md);

console.log('\n--- results ---');
for (const r of results) {
  console.log(`\n[${r.label}] ${r.ok ? 'OK' : 'FAIL'} ${r.ms}ms\n${r.text.slice(0, 400)}`);
}
console.log('\nWrote', jsonPath);
console.log('Wrote', mdPath);
