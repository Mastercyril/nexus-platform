"""Gen-6 memory recall & self-evolution bridge for QAI2 Standalone v21.

Reads and updates config/memory/{qamemory.json, topic_weights.json, episodic_memory.json}
synced from Joseph's Google Drive QAI2 Evolution folder.
"""
from __future__ import annotations

import datetime
import json
import re
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT = Path(__file__).resolve().parents[1]
MEM_DIR = ROOT / "config" / "memory"
QA_PATH = MEM_DIR / "qamemory.json"
TOPIC_WEIGHTS_PATH = MEM_DIR / "topic_weights.json"
EPISODIC_PATH = MEM_DIR / "episodic_memory.json"

STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "what", "how", "can",
    "are", "you", "your", "into", "about", "does", "will", "have", "use",
}


def _read_json(path: Path, default: Any) -> Any:
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return default
    return default


def _write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def _keywords(text: str) -> List[str]:
    words = re.findall(r"[a-zA-Z0-9_-]{3,}", text.lower())
    return [w for w in words if w not in STOPWORDS]


def load_topic_weights() -> Dict[str, Any]:
    return _read_json(
        TOPIC_WEIGHTS_PATH,
        {
            "generation": 6,
            "weights": {
                "QUANTUM": 1.2336,
                "REASONING": 1.1846,
                "MEMORY": 1.1366,
                "EVOLUTION": 1.1846,
                "GENOMICS": 1.1366,
                "CODE": 1.0895,
            },
            "fitness": 100.0,
        },
    )


def recall_memory(prompt: str, top_k: int = 3) -> List[Dict[str, Any]]:
    """Recall top-k relevant Q&A items from qamemory.json using keyword overlap."""
    qa = _read_json(QA_PATH, {})
    if not isinstance(qa, dict) or not qa:
        return []
    q_words = set(_keywords(prompt))
    if not q_words:
        return []

    scored: List[Tuple[float, str, Dict[str, Any]]] = []
    for question, entry in qa.items():
        if not isinstance(entry, dict):
            continue
        haystack = set(_keywords(question + " " + str(entry.get("answer", ""))))
        overlap = len(q_words & haystack)
        if overlap > 0:
            score = overlap / max(len(q_words), 1)
            scored.append((round(score, 4), question, entry))

    scored.sort(key=lambda x: x[0], reverse=True)
    results = []
    for score, question, entry in scored[:top_k]:
        results.append(
            {
                "score": score,
                "question": question,
                "answer": entry.get("answer", ""),
                "source": entry.get("source", ""),
                "date": entry.get("date", ""),
            }
        )
    return results


def learn_qa(question: str, answer: str, source: str = "qai2-v21-live", topic: str = "QUANTUM") -> Dict[str, Any]:
    """Store a new Q&A pair in qamemory.json and bump the topic weight."""
    today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    qa = _read_json(QA_PATH, {})
    qa[question] = {"answer": answer, "source": source, "date": today}
    _write_json(QA_PATH, qa)

    tw = load_topic_weights()
    weights = tw.setdefault("weights", {})
    key = topic.upper()
    weights[key] = round(min(3.0, float(weights.get(key, 1.0)) + 0.02), 4)
    tw["generation"] = int(tw.get("generation", 6)) + 1
    _write_json(TOPIC_WEIGHTS_PATH, tw)

    ep = _read_json(EPISODIC_PATH, {"episodes": []})
    ep.setdefault("episodes", []).append(
        {
            "ts": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
            "kind": "learn",
            "payload": {"entity": key, "question": question[:120], "source": source},
        }
    )
    _write_json(EPISODIC_PATH, ep)
    return {"ok": True, "generation": tw["generation"], "weights": weights, "total_qa": len(qa)}


def record_chat_episode(prompt: str, entity: str, engine_used: str, fallback_used: bool) -> Dict[str, Any]:
    """Append a chat turn to episodic_memory.json for continuous evolution."""
    ep = _read_json(EPISODIC_PATH, {"episodes": []})
    entry = {
        "ts": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
        "kind": "chat",
        "payload": {
            "entity": entity,
            "engine": engine_used,
            "fallback_used": fallback_used,
            "prompt_preview": prompt[:120],
        },
    }
    ep.setdefault("episodes", []).append(entry)
    _write_json(EPISODIC_PATH, ep)
    return entry
