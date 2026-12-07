# QAI Dual Models — NEXUS / 13th Chamber

## Models

| Role | Default ID | Source |
|------|------------|--------|
| **House** | `josephdougherty483/qai2` | Ollama · Llama 3.2 ~3.2B · quantum SYSTEM |
| **Deep** | `josephdougherty483/qai2-qtransform` | Ollama sibling · stronger assist path |
| **Optional** | Host `Mastercyril1/Cyril-QAI` (9B Qwen line) and set env below | Hugging Face |

## Env (Modal + Vercel)

```
QAI2_BASE=https://mastercyril--qai-service-ollamamultiserver-serve.modal.run
QAI2_MODEL=josephdougherty483/qai2
QAI2_DEEP_MODEL=josephdougherty483/qai2-qtransform
```

When Cyril-QAI is served from Ollama/Modal:

```
QAI2_DEEP_MODEL=josephdougherty483/qai2-cyril
# or whatever tag you create after:
#   ollama create josephdougherty483/qai2-cyril -f Modelfile
```

## Routing

- **House / fast / NEXUS Agent default** → `QAI2_MODEL` (qai2)
- **Deep / research / math / code / supreme / Deep Assist** → `QAI2_DEEP_MODEL` (qai2-qtransform or Cyril-QAI)
- Gemini Flash remains fallback only if QAI endpoints fail

## Files

- `api/qai-models.js` — shared resolver + `qai2Chat()`
- `api/chat.js` — house vs deep selection
- `api/agent.js` — scheduled/agent runs prefer deep model
- `api/mcp.js` — `list_models` returns both

## Host Cyril-QAI (9B) later

1. Accept gate on https://huggingface.co/Mastercyril1/Cyril-QAI
2. Download GGUF (or convert), create Ollama tag with QAI SYSTEM prompt
3. Ensure Modal Ollama multi-server can pull that tag
4. Set `QAI2_DEEP_MODEL` to the new tag and redeploy
