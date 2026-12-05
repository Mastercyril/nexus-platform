# Image generation on Vercel

Nexus sends image-generation requests from the server to Google's Gemini API. The API key is never sent to the browser. The image action uses `GEMINI_IMAGE_MODEL` if set, and otherwise `gemini-2.5-flash-image`.

## Required Vercel setup

In the Vercel project connected to this repository, open **Settings → Environment Variables** and add:

- `GEMINI_API_KEY` — a valid Google AI Studio / Gemini API key for a project that has image-generation access. Keep it server-only; do not use a `VITE_` prefix.
- Optional: `GEMINI_IMAGE_MODEL` — override the default with an image-generation model enabled for that API project.

Apply the key to the environments you use (Production, Preview, and Development), save, then redeploy the latest commit. Check Google AI project billing, API enablement, and model availability if Google rejects the request. QAI2 is the text model and does not provide image generation by itself.

The app reports actionable messages for missing credentials, unavailable models, authorization/billing, and exhausted quota rather than exposing raw provider errors. No application can prevent Google from rejecting an invalid key, a model the project cannot access, or a request over quota; those require correcting the provider/Vercel configuration.
