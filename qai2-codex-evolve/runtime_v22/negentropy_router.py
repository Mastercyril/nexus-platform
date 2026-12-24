"""Negentropy-gated routing helper.

Decides whether a primary local model's confidence distribution is sharp enough
to serve directly, or whether to escalate to the backup model.

Math used (pure information theory, zero hardcoded physics constants):
- Given non-negative candidate scores ``scores`` (e.g., logit/vote weights):
  normalize to probabilities p_i = s_i / sum(s).
- Shannon entropy: H(p) = -sum(p_i * log2(p_i)) bits.
- Normalized negentropy (certainty index):
  J_norm(p) = 1.0 - H(p) / log2(K)  in [0.0, 1.0], where K = len(scores).
  * J_norm == 1.0: completely concentrated on one choice (high certainty).
  * J_norm == 0.0: uniform distribution across K choices (maximum uncertainty).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence


@dataclass(frozen=True)
class RoutingDecision:
    target: str  # "multimodal-cloud" | "primary-qai2" | "fallback-cloud"
    negentropy: float
    entropy_bits: float
    reason: str


def _normalize(scores: Sequence[float]) -> list[float]:
    if not scores:
        raise ValueError("scores must be non-empty")
    if any(s < 0 or math.isnan(s) or math.isinf(s) for s in scores):
        raise ValueError("scores must be finite and non-negative")
    total = sum(scores)
    if total <= 0:
        return [1.0 / len(scores)] * len(scores)
    return [s / total for s in scores]


def shannon_entropy(scores: Sequence[float]) -> float:
    """Compute Shannon entropy H(p) in bits from non-negative scores."""
    probs = _normalize(scores)
    if len(probs) <= 1:
        return 0.0
    return -sum(p * math.log2(p) for p in probs if p > 0.0)


def normalized_negentropy(scores: Sequence[float]) -> float:
    """Return normalized negentropy J_norm in [0.0, 1.0]."""
    probs = _normalize(scores)
    k = len(probs)
    if k <= 1:
        return 1.0
    max_h = math.log2(k)
    j = 1.0 - (shannon_entropy(probs) / max_h)
    return max(0.0, min(1.0, j))


def choose_route(
    scores: Sequence[float],
    *,
    has_media: bool = False,
    primary_available: bool = True,
    min_negentropy: float = 0.25,
) -> RoutingDecision:
    """Select routing target using media presence, availability, and negentropy."""
    if has_media:
        return RoutingDecision(
            target="multimodal-cloud",
            negentropy=1.0,
            entropy_bits=0.0,
            reason="multimodal payload detected; route directly to the multimodal model",
        )

    h = shannon_entropy(scores)
    j = normalized_negentropy(scores)

    if not primary_available:
        return RoutingDecision(
            target="fallback-cloud",
            negentropy=j,
            entropy_bits=h,
            reason="primary QAI2/Ollama endpoint unavailable",
        )

    if j >= min_negentropy:
        return RoutingDecision(
            target="primary-qai2",
            negentropy=j,
            entropy_bits=h,
            reason=f"primary certainty {j:.3f} >= threshold {min_negentropy:.3f}",
        )

    return RoutingDecision(
        target="fallback-cloud",
        negentropy=j,
        entropy_bits=h,
        reason=f"primary certainty {j:.3f} < threshold {min_negentropy:.3f}; escalating to fallback",
    )
