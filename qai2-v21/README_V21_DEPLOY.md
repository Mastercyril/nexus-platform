# QAI2 Standalone v21 + Vercel Deployment Guide

## What's Upgraded in v21
- **Primary Chat Engine:** `josephdougherty483/qai2` on Ollama (`engine/router.py`, `ollama/Modelfile.qai2-v21`)
- **Automatic Fallback:** Google Gemini (`gemini-2.5-flash`) whenever QAI2/Ollama is offline, times out, or errors
- **Offline Safety Net:** `local-q` Q-Token / QLink / S-Route + Gen-6 `qamemory.json` recall
- **Pre-loaded Gen-6 Memory (2026-12-05):** `config/memory/{topic_weights.json, qamemory.json, episodic_memory.json}`
- **Vercel Drop-In Routes:** `vercel/api/chat.js` and `vercel/api/health.js`

## 1. Bake the v21 Ollama Model
```bash
ollama pull josephdougherty483/qai2
ollama create qai2-v21 -f ollama/Modelfile.qai2-v21
```

## 2. Commit & Push to GitHub (`mastercyril/nexus_platform`)
```bash
# Copy vercel/api/* into your nexus_platform/api/ folder (and engine/, server/, config/ as needed)
git add .
git commit -m "Upgrade Quantum Nexus to QAI2 v21 (Ollama primary + Gemini fallback)"
git push origin main
```

## 3. Configure Vercel Environment Variables
In Vercel Project Settings -> Environment Variables for `quantumnexus`:
- `QAI2_API_URL` = URL of your hosted `server/app.py` (e.g. Modal/VPS endpoint), OR
- `OLLAMA_HOST` = reachable Ollama URL (e.g. Cloudflare Tunnel / Tailscale Funnel / Modal)
- `OLLAMA_MODEL` = `josephdougherty483/qai2` (or `qai2-v21`)
- `GEMINI_API_KEY` = your Google Gemini API key (fallback)
- `GEMINI_MODEL` = `gemini-3.5-flash-lite` (optional; the app also tries gemini-flash-latest, gemini-flash-lite-latest, then gemini-2.5-flash-lite)

## 4. Verify Live Deployment
```bash
curl https://nexus-platform-nexus-1b3b.vercel.app/api/health
curl -X POST https://nexus-platform-nexus-1b3b.vercel.app/api/chat \
  -H "Content-Type: application/json" \
  -d '{"prompt":"Status check: confirm QAI2 v21 routing and Q-Token state."}'
```
