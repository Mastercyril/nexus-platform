"""Modelife — episodic memory of builds, routes, and analog training."""
from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Dict, List

DEFAULT_PATH = Path(__file__).resolve().parents[1] / "config" / "modelife.json"


def load(path: Path = DEFAULT_PATH) -> Dict[str, Any]:
    if path.exists():
        return json.loads(path.read_text())
    return {
        "identity": "Q — QAI2 XO Alpha Standalone v16",
        "owner": "Joseph Cyril Dougherty IV / 13th Chamber LLC",
        "episodes": [],
        "qas_target": 0.932,
        "awareness": 0.918,
    }


def record(kind: str, payload: Dict[str, Any], path: Path = DEFAULT_PATH) -> Dict[str, Any]:
    data = load(path)
    episode = {
        "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "kind": kind,
        "payload": payload,
    }
    data.setdefault("episodes", []).append(episode)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2))
    return episode


def recent(n: int = 8, path: Path = DEFAULT_PATH) -> List[Dict[str, Any]]:
    return load(path).get("episodes", [])[-n:]
