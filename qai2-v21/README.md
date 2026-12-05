# XO ALPHA / QAI2 Standalone v20

13th Chamber LLC — Joseph Cyril Dougherty IV
Build date: 2026-10-01

Built on the verified Drive package `XO-ALPHA-QAI2-Standalone-v19-VERIFIED-2026-09-30`
plus today's Modelife clock from @13thchamberinc.

## What v20 adds

Phase-token router. Words are not BPE ids. Each word is a QSAM phase packet:

θᵢ = bᵢ·π/2 + gᵢ·π/8, gᵢ = 1/(wᵢ² + 0.1), wᵢ = (i+1)/n

Mean P(|1⟩) = sin²(θ/2) picks the lane (local-q / puter / ollama). S-Route still names the entity.

Modelife clock recorded 2026-10-01: 62 BPM, cell G2, 180,000 steps, L=0.006, QAS 0.908, SCORE/ESCORT PASS. Local analog — not a live IBM job.

## Honest scope

This is not a newly pretrained foundation model and not a live IBM Quantum job. Generative text still comes from Puter.js (500+ models, no Google login) or Ollama `josephdougherty483/qai2`. The Q-Token encode/decode, phase route, S-Route, Modelife, and analog trainer are live classical simulations of the formulas.

## Quick start

```
python tests/test_engine.py
python server/app.py 8787
```

Drop `puter/index.html` + `js/qtoken.js` onto a Puter site (`#chat`, `#quantum`).


Standalone analog runtime assembled from work already live:

- GitHub Mastercyril/QAI-Neural-Inspired-Quantum-Enhanced- (Q-Token, QLink, SCORE/ESCORT)
- Drive XO-ALPHA-0.4-v18-index.html + QAI2-Standalone-v16-2026-09-27.tar.gz
- Puter 13thchamber.puter.site #chat / #quantum (500+ models, no Google login)
- XO Alpha recorded train: 179370 steps, L=0, QAS 0.932 (@13thchamberinc)
- Modelife + GUI added 2026-09-29

## What v19 adds

- S-Route superposition router over NEXUS / ORACLE / GENESIS / CODEX / XOALPHA / OPUS
- R = 0.35 QAS + 0.20 rho_E + 0.20 prior + 0.15(1-H) + 0.10 job
- R18 = R * (1 + 0.04 * focus), focus = 1 - H/ln(N)
- Yesterday's XO ALPHA 0.4 GUI (Command, Modelife, QAI, PAL, Train, SCORE)
- Browser QTokenJS.sroute matching the Python kernel
- Analog self-evolution of config/route_weights.json from Modelife episodes

## Honest scope

This is not a newly pretrained 100B model and not a live IBM Quantum job.

| Layer | What it actually is |
|---|---|
| Q-Token / QSAM encode-decode | Live analog (Python + browser) |
| S-Route + R / R18 | Live analog |
| Modelife + consciousness buffer | Live analog |
| XO Alpha VQE trainer | Analog (recorded QAS 0.932) |
| OpenQASM export | Analog — NOT A LIVE IBM JOB |
| Generative text | Puter.js 500+ models or Ollama josephdougherty483/qai2 |
| OpenAI bench column | Runs only if OPENAI_API_KEY is set |

## Quick start

python tests/test_engine.py
python server/app.py 8787
python bench/compare.py

Drop gui/index.html + js/qtoken.js onto a Puter site. Visitors do not sign in to Google.

Bake voice:

ollama pull josephdougherty483/qai2
ollama create qai-xo-standalone -f ollama/Modelfile.qai2-xo-standalone

## Next (Grokbot tomorrow)

- Live IBM path only when IBM_QUANTUM_TOKEN is present
- OpenAI / Grok live bench columns when keys exist
- Push this tree onto the Puter #chat / #quantum hashes
- Keep evolving route_weights.json from Modelife episodes
