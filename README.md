# Nexus QAI2 v21

Cyril-QAI is the foundation flagship: Ollama model `josephdougherty483/qai2` (QAI2 Standalone v21). Gemini answers only if QAI2 does not.

- Everyday chat: `josephdougherty483/qai2` on the QAI2 host (`QAI2_BASE`, default Modal Ollama)
- Fallback: Gemini text only (`GEMINI_API_KEY`, default `gemini-2.5-flash`)
- Pictures and video: **Gemini models through Puter.js**, separate from QAI. Uses `PUTER_API_TOKEN`; no Studio or AI Gateway credential required.
- Deep assist: Fable. Deep: Argon. Q-Link is the spoken face.

Set `GEMINI_API_KEY` on the host. Do not commit it. Optional: `QAI2_MODEL`, `GEMINI_MODEL`, `QAI2_BASE`, `OLLAMA_HOST`, `QAI2_API_URL`.

The standalone kernel lives in `qai2-v21/`. Drop-in Vercel routes: `api/chat.js` and `api/health.js`.
See `qai2-v21/README_V21_DEPLOY.md`.


## Lane isolation (QAI2 vs Puter)

| Lane | When | Engine |
|---|---|---|
| **house** | Fast / default | **QAI2 only** (`josephdougherty483/qai2`). Gemini text/vision fallback. **Never Puter media.** |
| **Gemini media** | Create image / Create video, /pic, /video | Gemini renders using server-only `PUTER_API_TOKEN` through Puter.js. No Astra prerequisite or fallback into QAI or Gateway. |
| **fable** | Deep assist, workers, Q-Link, site build | Puter secondary (Argon delegate / Fable). If Puter quota fails → QAI2 safety net. |
| **carbon** | Math depth | Argon `argon_reason`. Quota fail → QAI2. |
| **argon** | Deep / research | Argon reason/research. Quota fail → QAI2. |

Puter lives in `src/lib/engines/puter-lanes.ts` and is only dynamically imported for non-house lanes. A Puter outage cannot take down house chat.

Env (Vercel): `ARGON_MCP_URL`, `ARGON_MCP_KEY`, `PUTER_API_TOKEN`, optional `WORDPRESS_URL` + `WORDPRESS_APP_PASSWORD` for memory pages.

### Grok bot

Mode `grok` is **your** Grok-bot on **QAI2** (`josephdougherty483/qai2`). Same foundation model as house chat, agent-style system prompt. Puter/Argon stay on deep-assist lanes only. Runtime is Vercel Quantum Nexus; Mintlify is docs-only if you use it later.

### Gemini image and video creation

Use the single **Create image / Create video** button pair and media prompt above chat, or `/pic` and `/video`. Duplicate creation controls are removed from Options and the chat composer. No separate Studio application, production service, or AI Gateway key is required. Regular QAI chat remains independent while media renders; generated messages are excluded from its context and memory. The internal `studio` history tag remains for compatibility.

Gemini receives the user's visual prompt directly through Puter.js using the server-only `PUTER_API_TOKEN`. Astra chat and its MCP credentials are not called, and upload-analysis `GEMINI_API_KEY` is never sent to Puter. `PUTER_MEDIA_TOKEN` is not used. No credentials are returned to the browser.

Puter.js Node integration: https://docs.puter.com/getting-started/
Image: https://docs.puter.com/AI/txt2img/ — Gemini 3.1 Flash Image, 512 tier.
Video: https://docs.puter.com/AI/txt2vid/ — Gemini Omni 1.2 Flash, 360p. Gemini Omni has no duration control; no unsupported `seconds` or `duration` option is sent.

Each explicit generation spends the Puter token owner's credits. No automatic regeneration or fallback provider is used. Keep the page open while rendering and save results promptly: hosted URLs may expire. Inline results over 4 MB are rejected to stay within the deployment response budget. Gemini Omni can return an inline MP4, so large clips may hit this limit; no durable video storage is implemented here.

Video can take up to 14 minutes at Puter. This app stops waiting after four minutes, within its five-minute function budget, and warns that the upstream job may still be running. It does not automatically submit another paid job. Check the Puter account before resubmitting. Durable long-running jobs and image/video editing are not included.

### File and photo uploads

Use the single **Attach files** control, then Send. Every attached text/code file,
PDF, JPEG/PNG/WebP photo, and extracted ZIP is analyzed by Gemini regardless of
Astra/Deep/house mode. Upload analysis defaults to `gemini-3.5-flash`, independently of the legacy house fallback setting; override with `GEMINI_ANALYSIS_MODEL` if needed. `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) takes priority over
Gateway/chamber credentials for uploads. It is server-only and sent in a header,
not in the request URL. With no direct key, the existing Gemini Gateway route can
still be used. Failures never fall through to blind text chat.

Limits remain six attachments / 3 MB encoded total, text up to 60,000 characters,
PDF up to 1.5 MB, and photos up to 15 MB before resizing. ZIPs support stored and
DEFLATE text/code members, with bounded expansion (60,000 bytes / 200 entries);
unsupported/binary or excessive archives fail visibly instead of truncating.
