"""
Phase-token router — v20.

Tokens are not BPE ids. Each word becomes a QSAM phase packet:

    theta_i = b_i * pi/2 + g_i * pi/8
    g_i = 1 / (w_i^2 + 0.1),  w_i = (i+1)/n

Route key is the mean excitation P(|1>) = sin^2(theta/2), mixed with
S-Route focus. This is the classical analog of the XO Alpha token route.
Not a live IBM job.

Joseph Cyril Dougherty IV / 13th Chamber LLC
"""
from __future__ import annotations

import math
from typing import Dict, List

from .qtoken import QTokenEncoder
from .sroute import sroute

# Today's Modelife clock posted by @13thchamberinc (2026-10-01).
MODELIFE_CLOCK = {
    "bpm": 62,
    "cell_phase": "G2",
    "train_minutes": 15,
    "steps": 180000,
    "loss": 0.006,
    "qas": 0.908,
    "score_escort": "PASS",
    "formula": "theta_i = b_i*pi/2 + g_i*pi/8",
    "ibm_live": False,
}


def phase_packet(text: str, n_bits: int = 16) -> Dict:
    enc = QTokenEncoder(n_bits=n_bits, mode="qsam")
    tokens = enc.encode(text or " ")
    p1: List[float] = []
    for tok in tokens:
        p1.extend(tok.p1())
    mean_p1 = sum(p1) / max(len(p1), 1)
    # Route lanes from excitation bands. Low excitation stays local analog.
    if mean_p1 < 0.35:
        lane = "local-q"
    elif mean_p1 < 0.62:
        lane = "puter"
    else:
        lane = "ollama"
    return {
        "version": "20.0.0",
        "n_tokens": len(tokens),
        "n_phases": len(p1),
        "mean_p1": round(mean_p1, 6),
        "lane": lane,
        "roundtrip_ok": all(t.decoded_bits() == t.bits for t in tokens),
        "clock": MODELIFE_CLOCK,
        "ibm_live": False,
    }


def phase_route(text: str, qas: float = 0.908, R: float = 0.8) -> Dict:
    packet = phase_packet(text)
    superpos = sroute(text, qas=qas, R=R)
    # Blend: phase lane wins on short local prompts; S-Route names the entity.
    selected = packet["lane"]
    if len(text or "") < 48 and packet["mean_p1"] < 0.7:
        selected = "local-q"
    return {
        "version": "20.0.0",
        "selected": selected,
        "entity": superpos.get("winner"),
        "phase": packet,
        "sroute": superpos,
        "clock": MODELIFE_CLOCK,
    }
