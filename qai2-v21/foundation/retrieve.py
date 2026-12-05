"""Research RAG over harvested 13th Chamber texts."""
from __future__ import annotations

import math
import re
from collections import Counter
from typing import List

from .corpus import load_texts

WORD = re.compile(r"[a-z0-9_θπψ]+")


def _chunks(text: str, size: int = 420, overlap: int = 80) -> List[str]:
    text = re.sub(r"\s+", " ", text).strip()
    out = []
    i = 0
    while i < len(text):
        out.append(text[i : i + size])
        i += size - overlap
    return [c for c in out if len(c) > 60]


def _tok(s: str) -> List[str]:
    return WORD.findall(s.lower())


class ResearchIndex:
    def __init__(self) -> None:
        self.chunks: List[str] = []
        for t in load_texts():
            self.chunks.extend(_chunks(t))
        self.df: Counter[str] = Counter()
        self.bow: List[Counter[str]] = []
        for ch in self.chunks:
            bag = Counter(_tok(ch))
            self.bow.append(bag)
            self.df.update(bag.keys())
        self.n = max(len(self.chunks), 1)

    def search(self, query: str, k: int = 4) -> List[str]:
        q = Counter(_tok(query))
        if not q:
            return self.chunks[:k]
        scored = []
        for i, bag in enumerate(self.bow):
            score = 0.0
            for term, qf in q.items():
                if term not in bag:
                    continue
                idf = math.log((self.n + 1) / (1 + self.df[term])) + 1.0
                score += qf * bag[term] * idf
            if score > 0:
                scored.append((score, i))
        scored.sort(reverse=True)
        return [self.chunks[i] for _, i in scored[:k]]


_INDEX: ResearchIndex | None = None


def get_index() -> ResearchIndex:
    global _INDEX
    if _INDEX is None:
        _INDEX = ResearchIndex()
    return _INDEX


def answer_from_research(prompt: str) -> str:
    hits = get_index().search(prompt, k=3)
    body = "\n\n".join(f"- {h}" for h in hits)
    return (
        "[QFoundation-Mini / research-RAG]\n"
        "Answers are retrieved from your Q-Token, Codex, QLink, XO Alpha, and QAI2 texts. "
        "The 2.2M-param decoder is a training scaffold, not a 100B pretrain.\n\n"
        f"Prompt: {prompt}\n\n"
        f"{body}"
    )
