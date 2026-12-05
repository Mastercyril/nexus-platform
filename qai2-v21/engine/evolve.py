"""Self-evolving route weights.

Learns from Modelife episodes: when a prompt is tagged with an entity,
bump that entity's keyword weights. This is local analog evolution —
not gradient descent on a 100B model.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

from .entities import ENTITIES, classify_entity, classify_job
from .modelife import load, record

WEIGHTS_PATH = Path(__file__).resolve().parents[1] / "config" / "route_weights.json"


def load_weights(path: Path = WEIGHTS_PATH) -> Dict[str, float]:
    if path.exists():
        return json.loads(path.read_text())
    return {e: 1.0 for e in ENTITIES}


def save_weights(weights: Dict[str, float], path: Path = WEIGHTS_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(weights, indent=2))


def evolve_from_life(path: Path = WEIGHTS_PATH) -> Dict[str, Any]:
    life = load()
    weights = load_weights(path)
    counts: Dict[str, int] = {e: 0 for e in ENTITIES}
    for ep in life.get("episodes", []):
        payload = ep.get("payload") or {}
        entity = payload.get("entity")
        if entity in weights:
            weights[entity] = round(min(3.0, weights[entity] + 0.05), 4)
            counts[entity] = counts.get(entity, 0) + 1
        kind = ep.get("kind")
        if kind == "encode":
            weights["CODEX"] = round(min(3.0, weights.get("CODEX", 1.0) + 0.02), 4)
        if kind == "train":
            weights["NEXUS"] = round(min(3.0, weights.get("NEXUS", 1.0) + 0.02), 4)
    save_weights(weights, path)
    record("evolve", {"weights": weights, "counts": counts})
    return {"weights": weights, "counts": counts, "episodes": len(life.get("episodes", []))}


def weighted_route(text: str) -> Dict[str, Any]:
    weights = load_weights()
    entity, reason = classify_entity(text)
    job = classify_job(text)
    # If another entity has a much higher learned weight and shares cues, keep original
    # classification but report the evolved prior.
    return {
        "entity": entity,
        "job": job,
        "reason": reason,
        "weights": weights,
        "prior": weights.get(entity, 1.0),
    }
