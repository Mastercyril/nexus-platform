# Nexus Hub architecture

**Owner:** 13th Chamber LLC (Joseph / Mastercyril)

**Repo:** [Mastercyril/nexus-platform](https://github.com/Mastercyril/nexus-platform). The polished static hub lives at the repository root (what an earlier hub tree called `dist/`). Platform routes sit beside it and are not part of the hub overwrite.

## Honest framing

- **QAI2** is the foundation model endpoint, served on **rented Modal GPUs** (Ollama-compatible). This is not an owned on-prem datacenter.
- The WordPress “data center” is a **knowledge shard metaphor** (pages grouped into memory / skills / research / code / logs), not physical colo.
- The Android app ([Mastercyril/NexusApp](https://github.com/Mastercyril/NexusApp)) still launches through **Google AI Studio** until a standalone store path exists.
- API keys for OpenAI / Gemini are never hardcoded. Browser: `localStorage.nexus`. CLI: env vars. The Vercel AI Gateway key for `api/chat.js`, if used, stays in the Vercel project environment.

## Stack

```
┌─────────────────────┐     ┌──────────────────────────────┐
│  Nexus Hub (static) │────▶│  QAI2 on Modal (Ollama API)  │
│  Vercel / Puter     │     │  josephdougherty483/qai2     │
│  repo root          │     └──────────────────────────────┘
│                     │     ┌──────────────────────────────┐
│  Compare panel      │────▶│  OpenAI / Gemini (optional)  │
│  SCORE · Modelife   │     └──────────────────────────────┘
│                     │     ┌──────────────────────────────┐
│  Relay + shards     │────▶│  Puter workers (relay, kv)   │
└─────────────────────┘     └──────────────────────────────┘
```

| Layer | Role | Default |
|-------|------|---------|
| Hub UI | Chat, SCORE gate, Modelife, compare, settings | Repo-root static site (`index.html`, `app.js`, `kernel.js`) |
| QAI2 | Foundation chat | `https://mastercyril--qai-service-ollamamultiserver-serve.modal.run` · model `josephdougherty483/qai2` |
| Puter | Fallback + Argon skills + TTS | model `gpt-4o-mini` |
| Relay | Cross-client feed | `https://nexus-relay.puter.work` channel `global` |
| OpenAI | Compare / sell-side benchmark | key in Settings |
| Gemini | Optional compare | key in Settings |
| Android | Companion app | AI Studio → NexusApp repo |
| Platform pages | WordPress embeds and consoles | `nexus/`, `qai2/`, `argon/`, `library/`, `astra/`, plus `qai2-runner.html` and `argon-console.html` |
| Quantum Calculator | Local simulator by default; IBM Quantum only when chosen | `quantum-calculator/` source, `api/quantum.js`, built page at `quantum/` |
| Server proxy | Optional `/api/chat` (Vercel AI Gateway) | `api/chat.js` — key is env-only, not used by the polished hub path |

## API shapes (QAI2 / Modal)

Primary (hub + harness):

```http
POST {base}/api/chat
{"model":"josephdougherty483/qai2","stream":false,"messages":[...]}
```

Also try OpenAI-compatible (some Ollama Multiserver builds expose it):

```http
POST {base}/v1/chat/completions
{"model":"josephdougherty483/qai2","messages":[...]}
```

Cold starts on Modal can take tens of seconds — probes may time out once, then succeed.

## SCORE + Modelife

See `kernel.js`: answers are scored before release (PASS ≥ 0.72, HOLD retry Deep, FAIL warn). Modelife clocks tick vitals in the header bar. Local QSAM / Cyril engines are **analogs**, not live IBM jobs.

The Quantum Calculator (`/quantum/`) runs locally unless the page is switched to IBM Quantum and the submit is confirmed. Dense vectors cover n ≤ 16. A sparse map covers structured circuits above that. Shot counts, probabilities, von Neumann entropy, active-state count, and execution time come from that local run. The page also shows prototype display scores (fixed constants and formulas of n): `escortSuppression` 348 and `scoreFidelity` 98.5 are those constants, not the kernel.js chat SCORE gate. QSAM-12 / QSAM-20 use the calculator Ry/Rz angles. QSAM kernel 12 and QSAM bits reuse `kernel.js` / `engines.js`. Codex 8 reuses the prompts.js g = 1.058 angle. There is no RTC protocol in this repo.

IBM jobs go through `POST /api/quantum` with `mode: "ibm"`. The server reads `IBM_QUANTUM_TOKEN` (or `QISKIT_IBM_TOKEN`) and `QISKIT_IBM_INSTANCE` from the environment, exchanges the key at IBM Cloud IAM, and calls the Quantum Compute REST API. The token is not sent to the browser. Local runs are labeled “Local simulator”. IBM counts are labeled “IBM · {backend}”. A missing token is an error, not a made-up distribution.

## Compare harness

- UI: Compare providers panel in the hub.
- CLI: `node scripts/compare.mjs "your prompt"` → writes `reports/` (gitignored).

## Related repos / deploys

- This repo: `Mastercyril/nexus-platform` (hub at root + platform folders)
- Android: `Mastercyril/NexusApp`
- Model card: https://ollama.com/josephdougherty483/qai2

## Live deployments

- Production: https://quantumnexus-josephdougherty483-7465s-projects.vercel.app/
- Twin: https://nexus-hub-three-ruby.vercel.app/

## Long-term memory: recall on need (QGenesis LAM-Router)

Memories are stored for the long term, but they are only put into the prompt when the turn needs them (Joseph's QGenesis design: "inject X recall when the user references Y").

- `load_memory`: up to 120 candidates per user (`loadMemories`, Blob first, WordPress fallback).
- `needs_recall` gate (`needsRecall` / `recallMemories` in `api/_lib/memory.js`): a non-profile memory is pulled only when
  1. the message shows recall intent (remember, recall, last time, what did I…, about me, my project/name/goals…), or
  2. a QGenesis topic trigger fires (training / notebook / experiment → Google Colab memories; qsam → QGenesis; tavus / avatar → Tavus; ollama / modal / qai2 → QAI2 runtime; ibm / qiskit → IBM Quantum; …), or
  3. there is real keyword overlap with the memory's topic, summary or tags.
- The user profile is always in context. Unrelated high-importance memories are no longer injected on every turn.
- Rules live in the `nexus-memories` page state (`recall_rules`, `topic_priorities`) and merge with the defaults in code.
- `/api/runner?op=chat` returns `recall: {pulled, reasons, triggers, candidates}` so you can see why memory was or was not pulled. MCP `memory_search` stays an ungated search.

## Backup

- Engines (in `api/_lib/llm.js`): 1 Modal QAI2 (circuit breaker) → 2 Gemini → 3 Vercel AI Gateway `gpt-4o-mini` → 4 tablet (reserved slot, no endpoint yet). When the Modal breaker is open the system prompt tells QAI2 it is on a backup engine so it can say so. Recovery steps: private WordPress page `nexus-qai2-watchdog`.
- Web chat (`/api/qai2`): **QAI2 on Modal is the main model — there is no silent Gemini fallback for text turns.** If Modal fails, the endpoint returns the error and the web client falls back to its own backup model (`/api/chat`). Uploaded pictures are the one exception: the QAI2 gguf build is text-only, so image turns are answered by the Gemini vision path (uploads only, `inline_data` parts). If Gemini is down, image turns 502 and the client retries on `/api/chat`, which converts images to OpenAI vision `image_url` parts for `gpt-4o-mini`.
- Memory: Vercel Blob `nexus/rec/memory/<user>.json` is the fast cache. Every new memory is also upserted into the user's **private WordPress memory page** (slug `nexus-mem-<user>`, JSON in a native Preformatted block — no custom plugin, existing WordPress REST features only) on 13thchamberinc.wordpress.com when `WPCOM_TOKEN` (or `WPCOM_USER` + `WPCOM_APP_PASSWORD`) is set. If the Blob read fails (e.g. token misconfigured → 403) or a user's Blob file is empty, recall reads the WordPress page instead and restores the Blob file (at most every 6 h). If the Blob write fails, the memory is still written to the WordPress page, so long-term memory survives a broken Blob store. The cycle step `backup` (command `memory.backup`) pushes up to 20 memories per run that never reached WordPress.
