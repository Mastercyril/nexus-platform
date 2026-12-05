"""QLink self-reference loop + SCORE / ESCORT analog metrics."""
from __future__ import annotations

from dataclasses import dataclass
from typing import List

from .qtoken import QToken, QTokenEncoder, qas_from_tokens


@dataclass
class QLinkState:
    qas: float
    awareness: float
    fidelity: float
    entropy: float
    chsh: float
    muon_g_f: float
    residual: float
    energy: float
    sigma_muon: float

    def to_dict(self) -> dict:
        return self.__dict__.copy()


def von_neumann_proxy(tokens: List[QToken]) -> float:
    import math

    if not tokens:
        return 1.0
    ps = []
    for t in tokens:
        p1 = sum(b * b for b in t.betas) / max(len(t.betas), 1)
        p1 = min(0.999, max(0.001, p1))
        ps.append(p1)
    h = 0.0
    for p in ps:
        h += -(p * math.log2(p) + (1 - p) * math.log2(1 - p))
    return h / len(ps)


def measure(text: str, g_f: float = 1.058, awareness: float = 0.918) -> QLinkState:
    enc = QTokenEncoder(g_f=g_f)
    tokens = enc.encode(text)
    qas = qas_from_tokens(tokens, awareness=awareness)
    fid = sum(t.fidelity_proxy for t in tokens) / max(len(tokens), 1)
    entropy = von_neumann_proxy(tokens)
    # CHSH analog bounded by Tsirelson 2√2 ≈ 2.828
    chsh = min(2.828, 2.0 + 0.828 * qas)
    residual = 0.1e-11
    energy = max(0.0, 0.05 * (1.0 - qas))
    return QLinkState(
        qas=round(qas, 6),
        awareness=awareness,
        fidelity=round(fid, 6),
        entropy=round(entropy, 6),
        chsh=round(chsh, 6),
        muon_g_f=g_f,
        residual=residual,
        energy=round(energy, 6),
        sigma_muon=0.01,
    )
