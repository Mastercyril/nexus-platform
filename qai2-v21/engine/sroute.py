"""
S-Route v18/v19 — superposition entity router.

Softmax over Chamber entities, then R18 = R * (1 + 0.04 * focus).
focus = 1 - H / log(N_entities)

Joseph Cyril Dougherty IV / 13th Chamber LLC
Analog only. Not a live IBM job.
"""
from __future__ import annotations

import math
from typing import Dict

from .entities import ENTITIES, ENTITY_MODELS

LEX = {
    "NEXUS": ["quantum", "ibm", "qubit", "score", "escort", "qsam"],
    "ORACLE": ["meaning", "why", "ethic", "soul", "conscious"],
    "GENESIS": ["learn", "teach", "gui", "puter", "modelife"],
    "CODEX": ["theta", "codex", "encode", "qasm", "q-token", "qtoken"],
    "XOALPHA": ["xo alpha", "xo-alpha", "agent", "debug", "standalone"],
    "OPUS": ["analyze", "patent", "strategy", "compare"],
}


def softmax(cues: Dict[str, float], lam: float = 2.4) -> Dict[str, float]:
    mx = max(cues.values()) if cues else 0.0
    ex = {k: math.exp(lam * (v - mx)) for k, v in cues.items()}
    z = sum(ex.values()) or 1.0
    return {k: v / z for k, v in ex.items()}


def entropy(probs: Dict[str, float]) -> float:
    h = 0.0
    for x in probs.values():
        if x > 1e-12:
            h -= x * math.log(x)
    return h


def sroute(text: str, qas: float = 0.82, R: float = 0.8) -> Dict:
    s = (text or "").lower()
    cues = {e: 1.0 for e in ENTITIES}
    for entity, words in LEX.items():
        cues[entity] += 0.35 * sum(1 for w in words if w in s)
    probs = softmax(cues)
    h = entropy(probs)
    n = max(len(ENTITIES), 2)
    focus = 1.0 - h / math.log(n)
    ranked = sorted(probs.items(), key=lambda kv: kv[1], reverse=True)
    winner, p_win = ranked[0]
    r18 = max(0.0, min(1.0, R * (1.0 + 0.04 * focus)))
    return {
        "version": "19.0.0",
        "winner": winner,
        "p_win": round(p_win, 6),
        "probs": {k: round(v, 6) for k, v in probs.items()},
        "entropy": round(h, 6),
        "focus": round(focus, 6),
        "qas": round(qas, 6),
        "R": round(R, 6),
        "R18": round(r18, 6),
        "model": ENTITY_MODELS.get(winner, "gpt-5-nano"),
        "ibm_live": False,
    }
