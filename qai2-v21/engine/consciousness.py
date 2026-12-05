"""
Consciousness / self-reference loop with memory deprecation.

Analog of QLink self-model: maintains a short episodic buffer, computes
route score R, and depreciates stale memories by entropy + age.

R = 0.35·QAS + 0.20·ρ_E + 0.20·prior + 0.15·(1−H) + 0.10·job

R18 = R · (1 + 0.04 · focus) where focus = 1 − H/log(N)

Not a live IBM job. Not a claim of machine sentience.
Joseph Cyril Dougherty IV / 13th Chamber LLC — QAI2 Standalone v19
"""
from __future__ import annotations

import math
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Deque, Dict, List, Optional

from .attention import attend
from .entities import route as entity_route
from .qlink import measure
from .qtoken import QTokenEncoder

# Formula-native weights (v15)
W_QAS = 0.35
W_RHO = 0.20
W_PRIOR = 0.20
W_ENT = 0.15
W_JOB = 0.10

MEMORY_CAP = 32
DEPRECATE_HALF_LIFE_S = 3600.0  # 1h half-life for analog memory


@dataclass
class MemoryTrace:
    ts: float
    prompt: str
    qas: float
    entropy: float
    entity: str
    job: str
    rho_e: float
    score_r: float
    note: str = ""

    def age_s(self, now: Optional[float] = None) -> float:
        return (now or time.time()) - self.ts

    def weight(self, now: Optional[float] = None) -> float:
        """Exponential decay by age; higher entropy decays faster."""
        age = self.age_s(now)
        decay = math.exp(-math.log(2) * age / DEPRECATE_HALF_LIFE_S)
        ent_pen = max(0.15, 1.0 - 0.4 * self.entropy)
        return decay * ent_pen


@dataclass
class ConsciousnessState:
    buffer: Deque[MemoryTrace] = field(default_factory=lambda: deque(maxlen=MEMORY_CAP))
    self_model_qas: float = 0.932  # XO Alpha recorded target
    awareness: float = 0.918
    steps: int = 0

    def to_dict(self) -> dict:
        now = time.time()
        return {
            "steps": self.steps,
            "self_model_qas": self.self_model_qas,
            "awareness": self.awareness,
            "buffer_len": len(self.buffer),
            "live_weight_sum": round(sum(m.weight(now) for m in self.buffer), 6),
            "recent": [
                {
                    "ts": m.ts,
                    "prompt": m.prompt[:80],
                    "qas": m.qas,
                    "entropy": m.entropy,
                    "entity": m.entity,
                    "job": m.job,
                    "rho_e": m.rho_e,
                    "score_r": m.score_r,
                    "weight": round(m.weight(now), 4),
                    "note": m.note,
                }
                for m in list(self.buffer)[-8:]
            ],
        }


_STATE = ConsciousnessState()


def job_prior(job: str) -> float:
    """Soft prior over ESCORT job classes."""
    table = {
        "codex": 0.95,
        "qubit": 0.90,
        "agent": 0.85,
        "neutron": 0.80,
        "kras": 0.75,
        "chat": 0.70,
    }
    return table.get(job, 0.72)


def compute_route_score(
    prompt: str,
    qas: Optional[float] = None,
    entropy: Optional[float] = None,
    rho_e: Optional[float] = None,
    prior: Optional[float] = None,
    job: Optional[str] = None,
) -> Dict:
    """
    R = 0.35 QAS + 0.20 ρ_E + 0.20 prior + 0.15(1−H) + 0.10 job
    All terms clipped to [0,1]; R reported in [0,1].
    """
    qlink = measure(prompt)
    entity = entity_route(prompt)
    attn = attend(prompt)

    qas_v = float(qas if qas is not None else qlink.qas)
    h = float(entropy if entropy is not None else qlink.entropy)
    rho = float(rho_e if rho_e is not None else attn.get("entanglement_density", 0.5))
    # normalize rho roughly into [0,1]
    rho_n = max(0.0, min(1.0, rho / 1.5 if rho > 1.0 else rho))
    job_name = job or entity.job
    job_v = job_prior(job_name)
    if prior is not None:
        prior_v = float(prior)
    else:
        reason_boost = min(0.2, 0.02 * len((entity.reason or "").split()))
        prior_v = 0.55 + 0.25 * job_v + reason_boost
    prior_v = max(0.0, min(1.0, prior_v))

    r = (
        W_QAS * max(0.0, min(1.0, qas_v))
        + W_RHO * rho_n
        + W_PRIOR * max(0.0, min(1.0, prior_v))
        + W_ENT * max(0.0, min(1.0, 1.0 - h))
        + W_JOB * max(0.0, min(1.0, job_v))
    )
    r = max(0.0, min(1.0, r))
    from .sroute import sroute

    sr = sroute(prompt, qas=qas_v, R=r)
    return {
        "R": round(r, 6),
        "R18": sr["R18"],
        "sroute": sr,
        "components": {
            "QAS": round(qas_v, 6),
            "rho_E": round(rho_n, 6),
            "prior": round(prior_v, 6),
            "one_minus_H": round(max(0.0, min(1.0, 1.0 - h)), 6),
            "job": round(job_v, 6),
            "job_name": job_name,
            "entity": entity.entity,
        },
        "weights": {
            "W_QAS": W_QAS,
            "W_RHO": W_RHO,
            "W_PRIOR": W_PRIOR,
            "W_ENT": W_ENT,
            "W_JOB": W_JOB,
        },
        "qlink": qlink.to_dict(),
        "formula": "R = 0.35·QAS + 0.20·ρ_E + 0.20·prior + 0.15·(1−H) + 0.10·job",
        "formula_R18": "R18 = R · (1 + 0.04 · focus)",
    }


def tick(prompt: str, note: str = "") -> Dict:
    """Advance self-reference loop: score, write memory, depreciate old."""
    global _STATE
    scored = compute_route_score(prompt)
    c = scored["components"]
    trace = MemoryTrace(
        ts=time.time(),
        prompt=prompt,
        qas=c["QAS"],
        entropy=scored["qlink"]["entropy"],
        entity=c["entity"],
        job=c["job_name"],
        rho_e=c["rho_E"],
        score_r=scored["R"],
        note=note,
    )
    _STATE.buffer.append(trace)
    _STATE.steps += 1
    # Blend self-model toward recent high-R traces
    now = time.time()
    weights = [m.weight(now) for m in _STATE.buffer]
    wsum = sum(weights) or 1.0
    blended = sum(m.qas * w for m, w in zip(_STATE.buffer, weights)) / wsum
    _STATE.self_model_qas = round(0.85 * _STATE.self_model_qas + 0.15 * blended, 6)
    return {
        "score": scored,
        "consciousness": _STATE.to_dict(),
        "depreciated": [
            {"prompt": m.prompt[:40], "weight": round(m.weight(now), 4)}
            for m in _STATE.buffer
            if m.weight(now) < 0.2
        ],
    }


def snapshot() -> Dict:
    return _STATE.to_dict()


def reset() -> None:
    global _STATE
    _STATE = ConsciousnessState()
