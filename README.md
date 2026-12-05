# Nexus QAI2 v21

Cyril-QAI is the foundation flagship: Ollama model `josephdougherty483/qai2` (QAI2 Standalone v21). Gemini answers only if QAI2 does not.

- Everyday chat: `josephdougherty483/qai2` on the QAI2 host (`QAI2_BASE`, default Modal Ollama)
- Fallback: Gemini (`GEMINI_API_KEY`, default `gemini-2.5-flash`)
- Pictures, video, and uploaded images: Gemini vision / image / Veo
- Deep assist: Fable. Deep: Argon. Q-Link is the spoken face.

Set `GEMINI_API_KEY` on the host. Do not commit it. Optional: `QAI2_MODEL`, `GEMINI_MODEL`, `QAI2_BASE`, `OLLAMA_HOST`, `QAI2_API_URL`.

The standalone kernel lives in `qai2-v21/`. Drop-in Vercel routes: `api/chat.js` and `api/health.js`.
See `qai2-v21/README_V21_DEPLOY.md`.
