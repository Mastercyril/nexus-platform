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
