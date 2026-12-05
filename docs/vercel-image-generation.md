# Studio lane (images and video)

Create image and Create video live in the Options menu under **Studio**. That lane never calls QAI2 and never reads `GEMINI_API_KEY`.

A 401 or 402 from the studio stays in the studio. QAI chat keeps using QAI2, with `GEMINI_API_KEY` only as a text fallback.

## Keys

- `GEMINI_MEDIA_API_KEY` — optional, studio images only. Do not reuse the QAI text key. The key you used before had no Veo video models, which is why video was hitting 404/401/403 on the shared key.
- Studio video uses the separate xAI video lane (`XAI_API_KEY`), not Gemini Veo and not QAI.
- If the media Gemini key is missing or rejected, images fall through to that same separate lane. They never fall through into QAI.

Set `GEMINI_MEDIA_API_KEY` in the Vercel project (Production, Preview, Development), then redeploy. Do not commit the key.
