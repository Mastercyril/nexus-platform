"""Load QFoundation-Mini and generate from a prompt."""
from __future__ import annotations

from pathlib import Path

import torch

from .model import QFoundation
from .tokenizer import QTokenizer

CKPT_DIR = Path(__file__).resolve().parent / "checkpoints"


def load_checkpoint(device: str = "cpu"):
    tok = QTokenizer.load(CKPT_DIR / "tokenizer.json")
    blob = torch.load(CKPT_DIR / "qfoundation_mini.pt", map_location=device, weights_only=False)
    cfg = blob["config"]
    model = QFoundation(
        cfg["vocab_size"],
        d_model=cfg["d_model"],
        n_layer=cfg["n_layer"],
        n_head=cfg["n_head"],
        block_size=cfg["block_size"],
    )
    model.load_state_dict(blob["model"])
    model.eval()
    return model, tok, blob.get("meta", {})


def generate(prompt: str, max_new: int = 80, temperature: float = 0.85) -> dict:
    model, tok, meta = load_checkpoint()
    ids = tok.encode(prompt, add_special=True)[:-1]  # drop eos so it continues
    idx = torch.tensor([ids], dtype=torch.long)
    out = model.generate(idx, max_new=max_new, temperature=temperature)
    text = tok.decode(out[0].tolist())
    return {"text": text, "meta": meta, "prompt": prompt}
