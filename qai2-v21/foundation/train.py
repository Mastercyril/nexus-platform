#!/usr/bin/env python3
"""Train QFoundation-Mini on harvested 13th Chamber research."""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from foundation.corpus import concat_corpus
from foundation.model import QFoundation
from foundation.tokenizer import QTokenizer, build_tokenizer

CKPT_DIR = ROOT / "foundation" / "checkpoints"


def make_dataset(tok: QTokenizer, text: str, block: int):
    ids = tok.encode(text, add_special=False)
    if len(ids) < block + 1:
        ids = ids * ((block + 2) // max(len(ids), 1) + 1)
    xs, ys = [], []
    step = max(8, block // 2)
    for i in range(0, len(ids) - block - 1, step):
        xs.append(ids[i : i + block])
        ys.append(ids[i + 1 : i + block + 1])
    return torch.tensor(xs, dtype=torch.long), torch.tensor(ys, dtype=torch.long)


def train(steps: int = 250, batch: int = 8, lr: float = 3e-4) -> dict:
    text = concat_corpus()
    tok = build_tokenizer([text], min_count=2, max_vocab=3500)
    CKPT_DIR.mkdir(parents=True, exist_ok=True)
    tok.save(CKPT_DIR / "tokenizer.json")

    block = 96
    X, Y = make_dataset(tok, text, block)
    device = torch.device("cpu")
    model = QFoundation(tok.vocab_size, d_model=192, n_layer=4, n_head=4, block_size=block).to(device)
    ckpt_path = CKPT_DIR / "qfoundation_mini.pt"
    start_step = 0
    if ckpt_path.exists():
        blob = torch.load(ckpt_path, map_location=device, weights_only=False)
        if blob.get("config", {}).get("vocab_size") == tok.vocab_size:
            model.load_state_dict(blob["model"])
            start_step = int(blob.get("meta", {}).get("steps") or 0)
            print("resumed from", ckpt_path, "at", start_step)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=0.01)
    nparams = sum(p.numel() for p in model.parameters())

    t0 = time.time()
    losses = []
    model.train()
    for step in range(1, steps + 1):
        global_step = start_step + step
        ix = torch.randint(0, X.size(0), (min(batch, X.size(0)),))
        xb, yb = X[ix].to(device), Y[ix].to(device)
        _, loss = model(xb, yb)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        losses.append(float(loss.item()))
        if step == 1 or step % 25 == 0 or step == steps:
            print(f"step {global_step:4d} loss {loss.item():.4f} vocab {tok.vocab_size} n={nparams}")

    ckpt = {
        "model": model.state_dict(),
        "config": {
            "vocab_size": tok.vocab_size,
            "d_model": 192,
            "n_layer": 4,
            "n_head": 4,
            "block_size": block,
        },
        "meta": {
            "name": "QFoundation-Mini",
            "version": "14.1.0",
            "owner": "Joseph Cyril Dougherty IV / 13th Chamber LLC",
            "params": nparams,
            "steps": start_step + steps,
            "final_loss": losses[-1],
            "elapsed_s": round(time.time() - t0, 2),
            "note": "Research-pretrained analog LM. Not a 100B foundation model. Not a live IBM job.",
        },
    }
    torch.save(ckpt, CKPT_DIR / "qfoundation_mini.pt")
    (CKPT_DIR / "train_meta.json").write_text(json.dumps(ckpt["meta"], indent=2))
    print("wrote", CKPT_DIR / "qfoundation_mini.pt")
    return ckpt["meta"]


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 250
    train(steps=n)
