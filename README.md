# Nexus · 13th Chamber

This repository (`nexus-platform`) is the web hub and platform. The repository root is the polished static orchestration hub deployed to Vercel: QAI2 (foundation model on **rented Modal GPUs**), Puter fallback, SCORE/Modelife kernel, WordPress knowledge shards, and a **Compare providers** panel (QAI2 vs OpenAI vs optional Gemini).

> Honest: QAI2 is hosted on **Modal**, not an owned on-prem datacenter. The “data center” UI lists knowledge shards. Android still launches via Google AI Studio ([NexusApp](https://github.com/Mastercyril/NexusApp)).

## Live

| | |
|---|---|
| Production | https://quantumnexus-josephdougherty483-7465s-projects.vercel.app/ |
| Twin | https://nexus-hub-three-ruby.vercel.app/ |
| Android | https://github.com/Mastercyril/NexusApp |
| QAI2 on Modal | https://mastercyril--qai-service-ollamamultiserver-serve.modal.run |
| Model | `josephdougherty483/qai2` ([Ollama](https://ollama.com/josephdougherty483/qai2)) |

## Quick start

The hub is static files at the repo root (`index.html` title **Nexus · 13th Chamber**). No build step.

```bash
npx --yes serve . -l 8080
# http://localhost:8080
```

Open Settings — defaults are already wired:

| Setting | Default |
|---------|---------|
| QAI2 base | `https://mastercyril--qai-service-ollamamultiserver-serve.modal.run` |
| Model | `josephdougherty483/qai2` |
| Puter fallback | `gpt-4o-mini` |
| Relay | `https://nexus-relay.puter.work` · channel `global` |

Paste OpenAI / Gemini keys in Settings for the compare panel (stored in `localStorage` only). Keys are never committed.

## Compare vs OpenAI

**In the hub:** Compare providers → same prompt → latency + side-by-side answers.

**CLI harness** (`scripts/compare.mjs`):

```bash
node scripts/compare.mjs "Explain SCORE gate briefly"
OPENAI_API_KEY=sk-... node scripts/compare.mjs "Hello from Nexus"
```

Writes JSON + Markdown under `reports/` (gitignored). Probes both `/api/chat` and `/v1/chat/completions` on the Modal URL.

| Env | Default |
|-----|---------|
| `QAI2_BASE` | Modal URL above |
| `QAI2_MODEL` | `josephdougherty483/qai2` |
| `OPENAI_API_KEY` | optional; omit to skip OpenAI |
| `OPENAI_MODEL` | `gpt-4o-mini` |

## Deploy (Vercel)

The site root is this repository. `vercel.json` sets clean URLs and security headers. The hub itself is static. `api/chat.js` remains a separate serverless proxy (Vercel AI Gateway key stays in the project env, never in the repo).

```bash
npx vercel --prod
```

## IBM Quantum token

The calculator at `/quantum/` runs the local simulator unless IBM Quantum is selected and the submit checkbox is confirmed. Real jobs use `api/quantum.js`. The token is server-only.

In the Vercel project: **Settings → Environment Variables**. Add these for **Production** and **Preview**, then redeploy. Do not use a `NEXT_PUBLIC_` or `VITE_` name. Do not commit the value.

| Name | Value |
|------|--------|
| `IBM_QUANTUM_TOKEN` | IBM Cloud API key from the IBM Quantum Platform dashboard. `QISKIT_IBM_TOKEN` is accepted as the same key. |
| `QISKIT_IBM_INSTANCE` | Service CRN for the Quantum Compute instance. `IBM_QUANTUM_CRN` is accepted. If this is unset and the key can see exactly one quantum instance, the route uses that instance. |

Optional: `IBM_QUANTUM_REGION` (`us-east` or `eu-de`) and `IBM_QUANTUM_API_VERSION` (default `2026-04-15`).

Local Bell runs do not need the token. If IBM mode is submitted without `IBM_QUANTUM_TOKEN`, the API returns an error and does not invent counts. IBM submits on this route are capped at 32 qubits, 400 gates, and 8192 shots. The endpoint is as public as the site; the caps and the confirm flag are what keep a casual request from spending quota.

## Layout

| Path | What |
|------|------|
| `index.html`, `app.js`, `kernel.js`, `prompts.js`, `config.json` | Polished hub UI |
| `knowledge.json`, `corpus.json` | WordPress knowledge shards |
| `nexus-embed.js` | Drop-in relay embed for other pages |
| `vercel.json` | Clean URLs + security headers |
| `docs/ARCHITECTURE.md` | Stack diagram + honesty bounds |
| `scripts/compare.mjs` | QAI2 ↔ OpenAI harness |
| `api/` | Serverless `/api/chat` proxy (kept; gateway key is env-only) |
| `argon/`, `astra/`, `colab/`, `library/`, `modelfiles/`, `nexus/`, `qai2/` | Platform pages and model sources (kept) |
| `quantum-calculator/` | Quantum Calculator source: local dual-mode simulator (dense ≤16 qubits, sparse above), QSAM/Codex templates, and the React page |
| `quantum/` | Built calculator, linked from the hub. Rebuild with `npm run build:quantum` |
| `api/quantum.js` | `simulate` runs the local engine. `ibm` calls IBM Quantum only when `IBM_QUANTUM_TOKEN` is set on the server |
| `qai2-runner.html`, `argon-console.html` | Companion consoles (kept) |

## What the hub does

- Routes chat: QAI2 → Puter fallback; local QSAM/Codex + Cyril analogs; Argon Deep chain
- SCORE gate + Modelife vitals (`kernel.js`)
- Knowledge retrieval over WordPress shards
- Relay sync + status chips (QAI2 / OpenAI / Gemini / Relay)
- File upload, voice in/out
- Compare providers (QAI2 on Modal vs OpenAI vs optional Gemini)

## Related

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Android: https://github.com/Mastercyril/NexusApp
- QAI2 on Ollama: https://ollama.com/josephdougherty483/qai2
- Modal endpoint: `config.json` → `providers.qai2`
