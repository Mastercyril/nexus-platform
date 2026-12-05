"""Word + byte-fallback tokenizer for QFoundation-Mini."""
from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path
from typing import Iterable, List

SPECIAL = ["<pad>", "<bos>", "<eos>", "<unk>", "<qt>", "<codex>", "<xo>"]
TOKEN_RE = re.compile(r"[A-Za-z0-9_θπψαβγ]+|[^\sA-Za-z0-9]")


class QTokenizer:
    def __init__(self, stoi: dict[str, int]):
        self.stoi = stoi
        self.itos = {i: s for s, i in stoi.items()}
        self.pad_id = stoi["<pad>"]
        self.bos_id = stoi["<bos>"]
        self.eos_id = stoi["<eos>"]
        self.unk_id = stoi["<unk>"]

    @property
    def vocab_size(self) -> int:
        return len(self.stoi)

    def encode(self, text: str, add_special: bool = True) -> List[int]:
        ids = []
        if add_special:
            ids.append(self.bos_id)
        for tok in TOKEN_RE.findall(text.lower()):
            if tok in self.stoi:
                ids.append(self.stoi[tok])
            else:
                ids.append(self.unk_id)
        if add_special:
            ids.append(self.eos_id)
        return ids

    def decode(self, ids: Iterable[int]) -> str:
        words = []
        for i in ids:
            tok = self.itos.get(int(i), "")
            if tok in SPECIAL:
                continue
            words.append(tok)
        out = ""
        for w in words:
            if len(w) == 1 and not w.isalnum():
                out += w
            else:
                out += (" " if out and not out.endswith(" ") else "") + w
        return out.strip()

    def save(self, path: Path) -> None:
        path.write_text(json.dumps({"stoi": self.stoi}, indent=2))

    @classmethod
    def load(cls, path: Path) -> "QTokenizer":
        data = json.loads(path.read_text())
        return cls(data["stoi"])


def build_tokenizer(texts: List[str], min_count: int = 2, max_vocab: int = 4000) -> QTokenizer:
    counts: Counter[str] = Counter()
    for text in texts:
        counts.update(TOKEN_RE.findall(text.lower()))
    vocab = list(SPECIAL)
    for tok, n in counts.most_common():
        if tok in SPECIAL:
            continue
        if n < min_count:
            continue
        vocab.append(tok)
        if len(vocab) >= max_vocab:
            break
    stoi = {t: i for i, t in enumerate(vocab)}
    return QTokenizer(stoi)
