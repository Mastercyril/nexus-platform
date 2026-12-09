# QAI2 Standalone v16 — Architecture

13th Chamber LLC · Joseph Cyril Dougherty IV · 2026-09-27

## Honest contract

This runtime is a **formula-native analog + router**, not a newly pretrained
100B LLM. Generative weight still comes from:

- Puter.js (500+ models, no paid Google login) at 13thchamber.puter.site
- Ollama `josephdougherty483/qai2` when the host has the tag
- Optional OpenAI-compatible `/v1/chat/completions`

The Q-Token, Q-Attention, QLink, consciousness, and XO trainer layers are
**live analogs**. OpenQASM export is marked `NOT A LIVE IBM JOB`.

## Formulas

Codex:

\[\theta_i = b_i \cdot \frac{\pi}{2} + g_f \cdot \frac{\pi}{8},\quad g_f = 1.058\]

QSAM:

\[g_i = \frac{1}{w_i^2 + 0.1},\quad w_i = \frac{i+1}{n},\quad
\theta_i = b_i \cdot \frac{\pi}{2} + g_i \cdot \frac{\pi}{8}\]

State:

\[|\psi\rangle = \bigotimes_i R_y(\theta_i)|0\rangle\]

Route score:

\[R = 0.35\cdot\mathrm{QAS} + 0.20\cdot\rho_E + 0.20\cdot\mathrm{prior}
 + 0.15\cdot(1-H) + 0.10\cdot\mathrm{job}\]

Q-Attention is pairwise \(\beta\) correlation, not \(\mathrm{softmax}(QK^\top)\).

## Streams

| Entity | Job bias | Puter model hint |
|---|---|---|
| NEXUS | qubit / neutron / kras | gemini-2.0-flash |
| ORACLE | meaning | claude-sonnet-4-6 |
| GENESIS | learn / gui / modelife | gpt-4o |
| CODEX | theta / encode | gpt-5-nano |
| XOALPHA | agent / xo alpha | gpt-5.3-codex |
| OPUS | analyze / patent | claude-opus-4-6 |

## Surfaces

- Local GUI: `GET /` → `gui/index.html` (Modelife tabs)
- Puter drop-in: `GET /puter` → hash routes `#chat` `#quantum` `#evolve`
- Live playground: https://13thchamber.puter.site/#chat
- Quantum Calculator: https://nexus-platform-nexus-1b3b.vercel.app/quantum/
- XO Alpha: https://13thchamberllc.grok.me
- Inc: https://13thchamberinc.puter.site
- GitHub harvest: Mastercyril/QAI-Neural-Inspired-Quantum-Enhanced-

## Self-evolution (analog)

1. Every encode / train / score / chat writes a Modelife episode.
2. `POST /v1/evolve` bumps entity route weights from those episodes.
3. Consciousness buffer depreciates memories with 1h half-life × entropy.
4. Self-model QAS blends toward high-R traces (target 0.932).

This is **not** gradient descent on a foundation model.
