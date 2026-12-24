"""Claim-ceiling gated memory & entropy-weighted forgetting module.

Design properties:
- Content-addressed SHA-256 entry IDs (avoids 16-bit hash collisions).
- Explicit claim-ceiling gating: entries without a non-empty ``claim_ceiling``
  are quarantined (or rejected when ``strict=True``) instead of promoted to
  active recall.
- Entropy-weighted retention scoring: measures Shannon entropy over normalized
  topic-hit counts so focused, high-signal entries retain weight longer than
  flat, noisy entries. Uses no hardcoded physics constants or fabricated metrics.
"""

from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional


def _sha256_id(title: str, insight: str, source: str) -> str:
    payload = f"{title.strip()}\n{insight.strip()}\n{source.strip()}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def distribution_entropy_bits(counts: Dict[str, int]) -> float:
    """Compute Shannon entropy H(p) in bits for a non-negative count dictionary."""
    positive = [c for c in counts.values() if c > 0]
    total = sum(positive)
    if total == 0 or len(positive) <= 1:
        return 0.0
    return -sum((c / total) * math.log2(c / total) for c in positive)


@dataclass
class MemoryEntry:
    entry_id: str
    title: str
    topic: str
    insight: str
    claim_ceiling: str
    source: str = ""
    age_days: float = 0.0
    topic_hits: Dict[str, int] = field(default_factory=dict)
    base_weight: float = 1.0
    status: str = "active"  # "active" | "quarantined"

    def retention_score(self, decay_rate: float = 0.05) -> float:
        """Compute entropy-weighted retention score in [0, inf).

        Higher focus (lower normalized Shannon entropy across topic hits) slows
        forgetting; uniform/unfocused hits decay faster.
        """
        age = max(0.0, self.age_days)
        n_topics = len([c for c in self.topic_hits.values() if c > 0])
        if n_topics <= 1:
            norm_entropy = 0.0
        else:
            norm_entropy = distribution_entropy_bits(self.topic_hits) / math.log2(n_topics)
        effective_decay = decay_rate * (1.0 + norm_entropy)
        return self.base_weight * math.exp(-effective_decay * age)


class ClaimCeilingMemory:
    """In-memory store enforcing claim-ceiling gating and entropy-weighted pruning."""

    def __init__(self, strict: bool = False, decay_rate: float = 0.05) -> None:
        self.strict = strict
        self.decay_rate = decay_rate
        self.active: Dict[str, MemoryEntry] = {}
        self.quarantined: Dict[str, MemoryEntry] = {}

    def ingest(
        self,
        *,
        title: str,
        topic: str,
        insight: str,
        claim_ceiling: Optional[str],
        source: str = "",
        age_days: float = 0.0,
        topic_hits: Optional[Dict[str, int]] = None,
        base_weight: float = 1.0,
    ) -> MemoryEntry:
        """Ingest a knowledge card, gating on non-empty ``claim_ceiling``."""
        cleaned_ceiling = (claim_ceiling or "").strip()
        entry_id = _sha256_id(title, insight, source)
        hits = dict(topic_hits) if topic_hits else {topic: 1}
        status = "active" if cleaned_ceiling else "quarantined"

        if status == "quarantined" and self.strict:
            raise ValueError(f"Card '{title}' rejected: missing required claim_ceiling")

        entry = MemoryEntry(
            entry_id=entry_id,
            title=title.strip(),
            topic=topic.strip(),
            insight=insight.strip(),
            claim_ceiling=cleaned_ceiling,
            source=source.strip(),
            age_days=age_days,
            topic_hits=hits,
            base_weight=base_weight,
            status=status,
        )
        if status == "active":
            self.active[entry_id] = entry
        else:
            self.quarantined[entry_id] = entry
        return entry

    def record_hit(self, entry_id: str, topic: str) -> None:
        """Record a recall hit for an active entry."""
        if entry_id not in self.active:
            raise KeyError(f"Active entry not found: {entry_id}")
        entry = self.active[entry_id]
        entry.topic_hits[topic] = entry.topic_hits.get(topic, 0) + 1

    def prune(self, min_retention: float = 0.25) -> List[str]:
        """Remove active entries whose entropy-weighted retention falls below threshold."""
        removed: List[str] = []
        for entry_id, entry in list(self.active.items()):
            if entry.retention_score(self.decay_rate) < min_retention:
                del self.active[entry_id]
                removed.append(entry_id)
        return removed

    def stats(self) -> Dict[str, int]:
        return {
            "active_count": len(self.active),
            "quarantined_count": len(self.quarantined),
        }
