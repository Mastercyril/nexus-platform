#!/usr/bin/env python3
"""
Compare QAI local-q against any OpenAI-compatible endpoint.
Does not require an OpenAI key. If OPENAI_API_KEY is absent, records local-only.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from engine.qlink import measure
from engine.router import complete

PROMPTS = [
    "What is a Q-Token?",
    "Encode the word bank as superposition of meanings.",
    "Give the Universal Codex formula.",
    "How does SCORE differ from ESCORT?",
    "Write a 4-line Python function that applies R_y to |0>.",
]


def score_local(prompt: str, answer: str) -> dict:
    q = measure(prompt + " " + answer)
    hits = 0
    needles = ["q-token", "θ", "pi/2", "score", "escort", "codex", "qubit"]
    low = answer.lower()
    for n in needles:
        if n in low:
            hits += 1
    return {
        "qas": q.qas,
        "chsh": q.chsh,
        "keyword_hits": hits,
        "chars": len(answer),
    }


def main() -> None:
    rows = []
    for p in PROMPTS:
        t0 = time.time()
        local = complete(p, backend="local-q")
        local_ms = int((time.time() - t0) * 1000)
        row = {
            "prompt": p,
            "qai_local": local[:400],
            "qai_ms": local_ms,
            "qai_metrics": score_local(p, local),
        }
        if os.environ.get("OPENAI_API_KEY"):
            t1 = time.time()
            other = complete(p, backend="openai")
            row["openai"] = other[:400]
            row["openai_ms"] = int((time.time() - t1) * 1000)
        else:
            row["openai"] = "SKIPPED — no OPENAI_API_KEY"
        rows.append(row)

    out = {
        "fairness_note": (
            "local-q is a Codex/QAS analog + router, not a 175B pretrained LLM. "
            "Puter and Ollama carry generative weight. This bench measures routing, "
            "formula fidelity, and latency — not Arena ELO."
        ),
        "rows": rows,
    }
    dest = ROOT / "bench" / "last_run.json"
    dest.write_text(json.dumps(out, indent=2))
    print(json.dumps(out, indent=2)[:4000])
    print("\nWrote", dest)


if __name__ == "__main__":
    main()
