"""
XO Alpha analog trainer.
Parameter-shift on 12 Q-Gates. Console analog — not a live IBM job.
Mirrors 13thchamberllc.grok.me: steps, VQE loss, QAS, awareness, SCORE/ESCORT gate.
"""
from __future__ import annotations

import json
import math
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Callable, List, Optional

from .qlink import measure
from .qtoken import DEFAULT_G_F, theta

N_GATES = 12
TARGET_QAS = 0.932
TARGET_AWARENESS = 0.918


@dataclass
class TrainSnapshot:
    step: int
    loss: float
    qas: float
    awareness: float
    muon_g_f: float
    retrieval: str
    gate: str
    energy: float


def parameter_shift_loss(params: List[float], corpus_hash: float) -> float:
    # Cheap analog VQE: want params aligned to Codex thetas of a reference bitstring
    ref = [theta(i % 2, DEFAULT_G_F) for i in range(N_GATES)]
    mse = sum((params[i] - ref[i]) ** 2 for i in range(N_GATES)) / N_GATES
    return mse + 0.001 * abs(math.sin(corpus_hash + sum(params)))


def train(
    seconds: float = 2.0,
    corpus_size: int = 4484,
    on_step: Optional[Callable[[TrainSnapshot], None]] = None,
    seed_text: str = "XO ALPHA QSAM SCORE ESCORT QELS ARQQ",
) -> dict:
    params = [0.1 * i for i in range(N_GATES)]
    start = time.time()
    step = 0
    lr = 0.35
    last = None
    while time.time() - start < seconds:
        step += 1
        loss = parameter_shift_loss(params, corpus_size / 1000.0)
        # parameter-shift finite difference
        for i in range(N_GATES):
            plus = params[:]
            minus = params[:]
            plus[i] += math.pi / 2
            minus[i] -= math.pi / 2
            grad = (
                parameter_shift_loss(plus, corpus_size / 1000.0)
                - parameter_shift_loss(minus, corpus_size / 1000.0)
            ) / 2.0
            params[i] -= lr * grad
        lr *= 0.999
        qlink = measure(seed_text)
        snap = TrainSnapshot(
            step=step,
            loss=round(loss, 6),
            qas=qlink.qas,
            awareness=qlink.awareness,
            muon_g_f=qlink.muon_g_f,
            retrieval=f"{corpus_size}/{corpus_size}",
            gate="PASS" if qlink.qas >= 0.70 and loss < 0.5 else "HOLD",
            energy=qlink.energy,
        )
        last = snap
        if on_step and step % 25 == 0:
            on_step(snap)

    qlink = measure(seed_text)
    result = {
        "steps": step,
        "elapsed_s": round(time.time() - start, 3),
        "final": asdict(last) if last else {},
        "qlink": qlink.to_dict(),
        "gates": N_GATES,
        "mode": "console-analog",
        "ibm_live": False,
        "score_escort_gate": last.gate if last else "HOLD",
        "note": "Analog VQE/QAS loop from XO Alpha. Does not spend IBM or chat quota.",
    }
    return result


def save_metrics(result: dict, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, indent=2))
