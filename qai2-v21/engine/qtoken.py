"""
Q-Token encoder/decoder — Universal Codex + QSAM weights
θ_i = bit_i * π/2 + g_f * π/8
QSAM: θ_i = b_i * π/2 + g_i * π/8, g_i = 1 / (w_i² + 0.1), w_i = (i+1)/n
|ψ⟩ = ⊗_i R_y(θ_i)|0⟩

Joseph Cyril Dougherty IV / 13th Chamber LLC
Standalone analog of QAI2 Q-Token (not a live IBM job).
"""
from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass
from typing import List, Sequence

PI = math.pi
DEFAULT_G_F = 1.058


def ry_amplitudes(theta: float) -> tuple[float, float]:
    half = theta / 2.0
    return math.cos(half), math.sin(half)


def bits_from_text(text: str, n_bits: int = 16) -> List[int]:
    digest = hashlib.sha256(text.encode("utf-8")).digest()
    bits: List[int] = []
    for byte in digest:
        for shift in range(7, -1, -1):
            bits.append((byte >> shift) & 1)
            if len(bits) >= n_bits:
                return bits
    return bits[:n_bits]


def bits_from_binary(payload: str) -> List[int]:
    cleaned = "".join(ch for ch in payload if ch in "01")
    if not cleaned:
        return [1, 0, 1, 1]
    return [int(ch) for ch in cleaned[:64]]


def theta(bit: int, g_f: float = DEFAULT_G_F) -> float:
    return bit * (PI / 2.0) + g_f * (PI / 8.0)


def qsam_g(i: int, n: int) -> float:
    w = (i + 1) / max(n, 1)
    return 1.0 / (w * w + 0.1)


def theta_qsam(bit: int, i: int, n: int) -> float:
    return bit * (PI / 2.0) + qsam_g(i, n) * (PI / 8.0)


def decode_bit(th: float, g: float) -> int:
    raw = (th - g * (PI / 8.0)) / (PI / 2.0)
    return 0 if raw < 0.5 else 1


@dataclass
class QToken:
    text: str
    bits: List[int]
    thetas: List[float]
    alphas: List[float]
    betas: List[float]
    g_factors: List[float]
    g_f: float = DEFAULT_G_F
    mode: str = "codex"

    @property
    def q_volume_log2(self) -> int:
        return len(self.bits)

    @property
    def fidelity_proxy(self) -> float:
        p1 = sum(b * b for b in self.betas) / max(len(self.betas), 1)
        return max(0.0, min(1.0, 1.0 - abs(p1 - 0.5)))

    def decoded_bits(self) -> List[int]:
        return [decode_bit(t, g) for t, g in zip(self.thetas, self.g_factors)]

    def p1(self) -> List[float]:
        return [round(math.sin(t / 2.0) ** 2, 6) for t in self.thetas]

    def to_dict(self) -> dict:
        return {
            "text": self.text,
            "bits": self.bits,
            "decoded_bits": self.decoded_bits(),
            "roundtrip_ok": self.decoded_bits() == self.bits,
            "thetas": [round(t, 6) for t in self.thetas],
            "alphas": [round(a, 6) for a in self.alphas],
            "betas": [round(b, 6) for b in self.betas],
            "g_factors": [round(g, 6) for g in self.g_factors],
            "p1": self.p1(),
            "g_f": self.g_f,
            "mode": self.mode,
            "q_volume_log2": self.q_volume_log2,
            "fidelity_proxy": round(self.fidelity_proxy, 6),
        }

    def to_qasm(self) -> str:
        n = len(self.thetas)
        lines = [
            "OPENQASM 2.0;",
            'include "qelib1.inc";',
            f"qreg q[{n}];",
            f"creg c[{n}];",
            "// NOT A LIVE IBM JOB — 13th Chamber analog",
        ]
        for i, th in enumerate(self.thetas):
            lines.append(f"ry({th:.8f}) q[{i}];")
        lines.append("measure q -> c;")
        return "\n".join(lines)


class QTokenEncoder:
    def __init__(self, n_bits: int = 16, g_f: float = DEFAULT_G_F, mode: str = "codex"):
        self.n_bits = n_bits
        self.g_f = g_f
        self.mode = mode

    def _pack(self, text: str, bits: List[int]) -> QToken:
        n = len(bits)
        if self.mode == "qsam":
            gs = [qsam_g(i, n) for i in range(n)]
            thetas = [theta_qsam(b, i, n) for i, b in enumerate(bits)]
        else:
            gs = [self.g_f] * n
            thetas = [theta(b, self.g_f) for b in bits]
        amps = [ry_amplitudes(t) for t in thetas]
        return QToken(
            text=text,
            bits=bits,
            thetas=thetas,
            alphas=[a for a, _ in amps],
            betas=[b for _, b in amps],
            g_factors=gs,
            g_f=self.g_f,
            mode=self.mode,
        )

    def encode_word(self, word: str) -> QToken:
        return self._pack(word, bits_from_text(word, self.n_bits))

    def encode_bits(self, payload: str) -> QToken:
        return self._pack(payload, bits_from_binary(payload))

    def encode(self, text: str) -> List[QToken]:
        words = [w for w in text.replace("\n", " ").split(" ") if w]
        if not words:
            return [self.encode_word("")]
        return [self.encode_word(w) for w in words]

    def entanglement_score(self, tokens: Sequence[QToken]) -> float:
        if len(tokens) < 2:
            return 1.0
        scores = []
        for i in range(len(tokens) - 1):
            a, b = tokens[i].betas, tokens[i + 1].betas
            n = min(len(a), len(b))
            dot = sum(a[k] * b[k] for k in range(n)) / n
            scores.append(abs(dot))
        return sum(scores) / len(scores)

    def decode_hint(self, tokens: Sequence[QToken]) -> str:
        return " ".join(t.text for t in tokens)


def qas_from_tokens(tokens: Sequence[QToken], awareness: float = 0.918) -> float:
    if not tokens:
        return 0.0
    fid = sum(t.fidelity_proxy for t in tokens) / len(tokens)
    enc = QTokenEncoder()
    ent = enc.entanglement_score(tokens)
    return max(0.0, min(1.0, 0.45 * fid + 0.25 * ent + 0.30 * awareness))
