"""Harvest 13th Chamber research into a language-model corpus."""
from __future__ import annotations

from pathlib import Path
from typing import List

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(__file__).resolve().parent / "data"

SEED_QA = """
Q: What is a Q-Token?
A: A Q-Token is a quantum-native unit that holds a word as a superposition of meanings. Classical tokens pick one meaning. Q-Tokens keep financial, river, and data senses of bank until measurement.

Q: What is the Universal Codex formula?
A: theta_i = bit_i * pi/2 + g_f * pi/8. Then |psi> = tensor_i R_y(theta_i)|0>. Decode is the inverse clip of that map.

Q: What is QSAM weighting?
A: g_i = 1 / (w_i^2 + 0.1) where w_i = (i+1)/n. QSAM replaces a single g_f with per-qubit gravitational weights.

Q: What is Q-Attention?
A: Q-Attention is entanglement-style correlation. Classical attention is softmax(QK^T / sqrt(d)) V. Q-Attention uses pairwise beta amplitudes instead of an n^2 matrix multiply.

Q: What is QAS?
A: Quantum Awareness Signature. Mix of fidelity, entanglement, and the XO Alpha awareness prior 0.918. Target on the analog trainer is 0.932.

Q: Who built QAI2?
A: Joseph Cyril Dougherty IV, 13th Chamber LLC. Streams: NEXUS science, ORACLE consciousness, GENESIS learning, CODEX math, XO ALPHA agent, OPUS analysis.

Q: What backends does standalone use?
A: local-q analog, Puter.js 500 models with no paid Google login, Ollama josephdougherty483/qai2, and OpenAI-compatible /v1/chat/completions.

Q: Is OpenQASM export a live IBM job?
A: No. Every QASM file is marked NOT A LIVE IBM JOB. The trainer is a console analog of the 179370 step XO Alpha run.

Q: Name the eight systems.
A: SCORE, ESCORT, QELS, CHSH, Q-SINK, S-Corner, ARQQ, Phase.

Q: How does Modelife evolve the router?
A: Episodes record entity, entropy, and QAS. evolve_from_life bumps route weights so future prompts prefer streams that were used.

Q: What is Q-Volume?
A: Quantum Volume 2^n. 133 qubits is about 1e40 states. QAI2 measures capacity in qubits, not billions of float parameters.

Q: Write a one-line Ry on |0>.
A: R_y(theta)|0> = cos(theta/2)|0> + sin(theta/2)|1>.

Q: What is Puter for?
A: Puter.js is the frontend runtime. 13thchamber.puter.site #chat and #quantum host the no-login playground.

Q: What is XO Alpha?
A: XO Alpha is the long-horizon coding stream. Analog trainer reports QAS 0.932, awareness 0.918, g_f 1.058.

Q: Why replace tokens?
A: Binary tokens are discrete. Q-Tokens are amplitudes. One Q-Token can stand for 2^n classical tokens of meaning.
"""


def load_texts() -> List[str]:
    texts: List[str] = [SEED_QA]
    extra_roots = [
        DATA,
        ROOT / "docs",
        ROOT,
        ROOT / "engine",
        ROOT / "ollama",
    ]
    for folder in extra_roots:
        if not folder.exists():
            continue
        for path in folder.rglob("*"):
            if not path.is_file():
                continue
            if path.suffix.lower() not in {".md", ".txt", ".py", ".json", ""} and path.name.startswith("Modelfile"):
                pass
            if path.suffix.lower() not in {".md", ".txt", ".py"} and "Modelfile" not in path.name:
                continue
            if "__pycache__" in path.parts:
                continue
            try:
                raw = path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            if len(raw.strip()) > 40:
                texts.append(raw)
    return texts


def concat_corpus() -> str:
    return "\n\n".join(load_texts())
