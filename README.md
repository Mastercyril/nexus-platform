# Nexus QAI2 v21

Cyril-QAI is the foundation flagship: Ollama model `josephdougherty483/qai2` (QAI2 Standalone v21). Gemini answers only if QAI2 does not.

- Everyday chat: `josephdougherty483/qai2` on the QAI2 host (`QAI2_BASE`, default Modal Ollama)
- Fallback: Gemini text only (`GEMINI_API_KEY`, default `gemini-2.5-flash`)
- Pictures and video: **Studio lane**, separate from QAI. Images may use `GEMINI_MEDIA_API_KEY`. Images and video can use the existing Hydrogen / AI Gateway studio route (`AI_GATEWAY_API_KEY`), or a separate xAI key. Neither reads `GEMINI_API_KEY`.
- Deep assist: Fable. Deep: Argon. Q-Link is the spoken face.

Set `GEMINI_API_KEY` on the host. Do not commit it. Optional: `QAI2_MODEL`, `GEMINI_MODEL`, `QAI2_BASE`, `OLLAMA_HOST`, `QAI2_API_URL`.

The standalone kernel lives in `qai2-v21/`. Drop-in Vercel routes: `api/chat.js` and `api/health.js`.
See `qai2-v21/README_V21_DEPLOY.md`.


## Lane isolation (QAI2 vs Puter)

| Lane | When | Engine |
|---|---|---|
| **house** | Fast / default | **QAI2 only** (`josephdougherty483/qai2`). Gemini text/vision fallback. **Never Puter. Never the studio lane.** |
| **studio** | Create image / Create video | Separate from QAI. `GEMINI_MEDIA_API_KEY` for stills, xAI for video. A 401/402 here does not call QAI. |
| **fable** | Deep assist, workers, Q-Link, site build | Puter secondary (Argon delegate / Fable). If Puter quota fails → QAI2 safety net. |
| **carbon** | Math depth | Argon `argon_reason`. Quota fail → QAI2. |
| **argon** | Deep / research | Argon reason/research. Quota fail → QAI2. |

Puter lives in `src/lib/engines/puter-lanes.ts` and is only dynamically imported for non-house lanes. A Puter outage cannot take down house chat.

Env (Vercel): `ARGON_MCP_URL`, `ARGON_MCP_KEY`, `PUTER_API_TOKEN`, optional `WORDPRESS_URL` + `WORDPRESS_APP_PASSWORD` for memory pages.

### Grok bot

Mode `grok` is **your** Grok-bot on **QAI2** (`josephdougherty483/qai2`). Same foundation model as house chat, agent-style system prompt. Puter/Argon stay on deep-assist lanes only. Runtime is Vercel Quantum Nexus; Mintlify is docs-only if you use it later.

### Studio menu and credentials

Use **Options → Create image / Create video**, or the dedicated Studio prompt and buttons. An empty prompt opens a dialog. Studio has its own request state: QAI chat remains available while media renders, and new Studio messages/errors are excluded from QAI conversation context and memory.

Studio accepts only provider-specific credentials: `GEMINI_MEDIA_API_KEY` (images), `XAI_API_KEY`, or `AI_GATEWAY_API_KEY` (Hydrogen route). `CHAMBER_TOKEN` and the house `GEMINI_API_KEY` are never reused for Studio authorization. Credentials must exist in the deployment's environment; a production-only Gateway key does not enable preview generation. No credential values are exposed to the browser.

Gateway clips use the SDK's asynchronous start/status protocol and preserve their operation references between requests. **Check video status** resumes the same clip without starting another paid job. The reference lasts for this page session; keep the page open while it renders. Authentication, billing, rate-limit, and network failures remain Studio errors and do not trigger a QAI fallback. Provider credit/access requirements still apply; error isolation cannot guarantee a successful paid generation.
