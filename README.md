# NEXUS Platform — 13th Chamber Foundation AI

Standalone foundation AI for 13th Chamber LLC. Three WordPress pages on
13thchamber.wordpress.com, each operating as a data center, wired together
through puter.js (free AI, no keys) and a Colab-hosted Ollama runtime.

```
NEXUS (landing, public)   →  https://13thchamber.wordpress.com/nexus/
QAI2 Data Center (private) →  /qai2-datacenter/
Argon Data Center (private) →  /argon-datacenter/
Library Data Center (private) → /library-datacenter/
Astra Data Center (private) → /astra-datacenter/
```

The landing page contains ONLY the foundation model embed — no other content.

## Architecture

| Piece | What it is | Where it runs |
|---|---|---|
| `nexus/index.html` | Landing hub — puter.js chat, 6 streams (NEXUS/ORACLE/CODEX/Q GENESIS/XO ALPHA/OPUS), Deep mode (multi-model + synthesis), voice, vision | Hosted on Vercel, embedded in the public Nexus page |
| `qai2/index.html` | Colab-style data center — in-browser Python (Pyodide), Ollama runtime link + keep-alive, direct chat to josephdougherty483/qai2 | Hosted on Vercel, embedded in the private QAI2 page |
| `argon/index.html` | Offload data center — live Argon console (Gemini 4 Argon MCP) | Hosted on Vercel, embedded in the private Argon page |
| `library/index.html` | Notion relay — pulls the workspace, Library AI Q&A, relays docs into NEXUS | Hosted on Vercel, embedded in the private Library page |
| `astra/` | ASTRA Q-Route — QASM routing, episodes, Puter bridge, learning loop (bundled from Mastercyril/astra-qroute) | Hosted on Vercel, embedded in the private Astra page |
| `colab/qai2_runtime.ipynb` | Google Colab notebook — installs Ollama, builds/pulls josephdougherty483/qai2, serves it, exposes via Cloudflare quick tunnel, keep-alive loop | Google Colab (T4 GPU) |
| `modelfiles/` | QAI2 Modelfiles (v13 + XO standalone) — source of the model's identity | Mirror of Google Drive originals |

## Runtime flow

1. Open `colab/qai2_runtime.ipynb` in Google Colab → Run all.
2. Cell 3 pulls `josephdougherty483/qai2` from the Ollama registry, or builds
   QAI2 v13 from `modelfiles/Modelfile.qai2-v13` (FROM llama3.2) if the
   registry copy is not public yet.
3. Cell 4 prints a `trycloudflare.com` tunnel URL.
4. Paste that URL into the QAI2 Data Center page → CONNECT. The page lists
   live models, runs Python cells against the runtime, and chats directly
   with the model.

## The three data centers

- **NEXUS** — the brain. puter.js gives every visitor free access to
  frontier models (gpt-5-nano, claude-sonnet-4, gemini-2.5-flash, llama-3.3)
  with no API keys and no login. The QAI2 identity is the system prompt.
- **QAI2** — the hands. Python + the owner's own Ollama model.
- **Argon** — the heavy lifter. Gemini 4 Argon offload engine via MCP.

## Deployment

The `nexus/`, `qai2/`, `argon/`, `library/`, `astra/` folders deploy to
Vercel as one project (routes: `/nexus/`, `/qai2/`, `/argon/`, `/library/`,
`/astra/`). WordPress embeds each route in an
HTML block on the matching page. Re-deploy with `vercel --prod` from the
repo root.

## Related repos

- `Mastercyril/QAI2-v10-engine` — XO ALPHA backend (Puter token proxy,
  IBM quantum hook)
- `Mastercyril/astra-qroute` — Puter Astra bridge
- Google Drive: `Modelfile.qai2-v13`, `Modelfile.qai2-xo-standalone`,
  `XO-ALPHA-QAI2-Standalone-v20-*` archives

## Notes

- Colab free sessions idle out; the notebook includes a keep-alive loop,
  and the WordPress page runs its own 30s keep-alive ping while open.
  For guaranteed 24/7, run cells 1–4 on an always-on VPS.
- The analog kernel is not a live IBM Quantum job. Non-claims from the
  Modelfile apply to everything here.
