"""Q-Attention analog: pairwise beta correlation instead of QK^T softmax."""
from __future__ import annotations

from typing import List, Sequence

from .qtoken import QToken, QTokenEncoder


def q_attention(tokens: Sequence[QToken]) -> List[List[float]]:
    if not tokens:
        return []
    n = len(tokens)
    matrix = [[0.0] * n for _ in range(n)]
    for i, a in enumerate(tokens):
        for j, b in enumerate(tokens):
            k = min(len(a.betas), len(b.betas))
            if k == 0:
                matrix[i][j] = 0.0
                continue
            dot = sum(a.betas[t] * b.betas[t] for t in range(k)) / k
            matrix[i][j] = round(abs(dot), 6)
    return matrix


def attend(text: str) -> dict:
    enc = QTokenEncoder()
    tokens = enc.encode(text)
    mat = q_attention(tokens)
    density = 0.0
    if mat:
        flat = [v for row in mat for v in row]
        density = sum(flat) / len(flat)
    return {
        "q_tokens": [t.text for t in tokens],
        "matrix": mat,
        "entanglement_density": round(density, 6),
        "note": "Analog Q-Attention. Not a live IBM entanglement job.",
    }
