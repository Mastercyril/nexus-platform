# Nexus QAI2 v21

Cyril-QAI is the foundation flagship: Ollama model `josephdougherty483/qai2` (QAI2 Standalone v21). Gemini answers only if QAI2 does not.

- Everyday chat: `josephdougherty483/qai2` on the QAI2 host (`QAI2_BASE`, default Modal Ollama)
- Fallback: Gemini text only (`GEMINI_API_KEY`). Model order: `gemini-3.5-flash-lite`, `gemini-flash-latest`, `gemini-flash-lite-latest`, `gemini-2.5-flash-lite`.
- Pictures and video: **Studio lane**, separate from QAI. Puter generation uses only `PUTER_MEDIA_TOKEN`; never the house or Fable credentials.
- Deep assist: Fable. Deep: Argon. Q-Link is the spoken face.

Set `GEMINI_API_KEY` on the host. Do not commit it. Optional: `QAI2_MODEL`, `GEMINI_MODEL`, `QAI2_BASE`, `OLLAMA_HOST`, `QAI2_API_URL`.

The standalone kernel lives in `qai2-v21/`. Drop-in Vercel routes: `api/chat.js` and `api/health.js`.
See `qai2-v21/README_V21_DEPLOY.md`.


## Lane isolation (QAI2 vs Puter)

| Lane | When | Engine |
|---|---|---|
| **house** | Fast / default | **QAI2 only** (`josephdougherty483/qai2`). Gemini text/vision fallback. **Never Puter. Never the studio lane.** |
| **studio** | Create image / Create video | Puter media API with `PUTER_MEDIA_TOKEN` only. No fallback into QAI or other providers. |
| **fable** | Deep assist, workers, Q-Link, site build | Puter secondary (Argon delegate / Fable). If Puter quota fails → QAI2 safety net. |
| **carbon** | Math depth | Argon `argon_reason`. Quota fail → QAI2. |
| **argon** | Deep / research | Argon reason/research. Quota fail → QAI2. |

Puter lives in `src/lib/engines/puter-lanes.ts` and is only dynamically imported for non-house lanes. A Puter outage cannot take down house chat.

Env (Vercel): `ARGON_MCP_URL`, `ARGON_MCP_KEY`, `PUTER_API_TOKEN`, optional `WORDPRESS_URL` + `WORDPRESS_APP_PASSWORD` for memory pages.

### Grok bot

Mode `grok` is **your** Grok-bot on **QAI2** (`josephdougherty483/qai2`). Same foundation model as house chat, agent-style system prompt. Puter/Argon stay on deep-assist lanes only. Runtime is Vercel Quantum Nexus; Mintlify is docs-only if you use it later.

### Studio menu and credentials

Use **Options → Create image / Create video**. An empty prompt opens a dialog. The top bar does not repeat those buttons. Studio has its own request state: QAI chat remains available while media renders, and new Studio messages/errors are excluded from QAI conversation context and memory.

Studio uses Puter's image/video generation API, not the Photo Studio or Video Studio editor websites. The menu and result labels remain neutral. Set `PUTER_MEDIA_TOKEN` as a server-only Secret in the deployment environment; never paste it into chat, source, browser storage, or a `VITE_` variable. Do not reuse `PUTER_API_TOKEN` (Fable), house Gemini, or Gateway credentials. Rotate any token exposed in chat. No credential value is returned to the browser.

Images use GPT Image 2.6 Flare; video requests one five-second Seedance 1.0 Lite clip at 864×480. Provider credits/access are required. A production-only credential does not enable preview generation. There are no automatic generation retries or fallback providers.

Puter can take up to 14 minutes for video, while this deployment's function budget is five minutes. Studio stops waiting after four minutes and reports that generation may still be running. It does not claim success, retry a paid job, or invoke QAI. Avoid immediately resubmitting after that error; check the media account first. Long-running durable job support is not part of this change. Keep the page open while rendering; generated asset URLs can be temporary.

Studio does not change or repair QAI chat authentication. Verify a real QAI model reply independently from media generation.

## Forge workspace

Open `/forge` (or **Forge** in the Nexus header) for Photo creator, Video creator,
and File analyzer. This is an additive workspace; existing Nexus tools are unchanged.

- Prompt refinement and text/code analysis use the existing house QAI2 path with Gemini text fallback disabled. The configured Colab backup may still answer; actual engine/model attribution is shown.
- Images/PDFs use existing Gemini vision analysis, not QAI2. Text/CSV/code and limited store-method ZIP extraction use the shared attachment validation contract. Six attachments maximum; 3 MB combined encoded payload. Nothing is sent for inference until Analyze is clicked.
- Photo/video generation reuses the existing AI Gateway Studio server functions and credentials. Generation is user-initiated, may incur provider charges, and never retries automatically. There is no claim that QAI2 is an image/video model.
- Pending video references survive refresh in this tab via sessionStorage. Check status retrieves the existing job rather than starting another. Forget reference explicitly does not cancel the provider job.
- Files/results are not saved to a database. The latest eight results remain in page memory; save them before leaving. Provider asset URLs may expire. No new account system or public file store is introduced.

UI checks (no paid inference): run `node scripts/forge-smoke.mjs http://127.0.0.1:8081`
against the local dev server or built preview. This exercises desktop/mobile navigation,
separate tool drafts, file selection/removal/errors/limits, prompt ideas, pending-job
restoration, duplicate prevention, horizontal overflow, and uncaught browser errors.
