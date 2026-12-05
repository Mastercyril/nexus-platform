"""QFoundation-Mini decoder.

Classical transformer decoder + Codex phase features mixed into token
embeddings. This is a real trainable language model. It is not a 100B
pretrain and it is not a live IBM circuit.
"""
from __future__ import annotations

import math

import torch
import torch.nn as nn
import torch.nn.functional as F

G_F = 1.058


class CodexFeature(nn.Module):
    """Inject θ = bit·π/2 + g_f·π/8 style phases into embeddings."""

    def __init__(self, d_model: int):
        super().__init__()
        self.proj = nn.Linear(8, d_model, bias=False)

    def forward(self, token_ids: torch.Tensor) -> torch.Tensor:
        # Deterministic 8-bit phase vector from token id
        bits = []
        x = token_ids
        for i in range(8):
            bits.append(((x >> i) & 1).float())
        bitstack = torch.stack(bits, dim=-1)  # [B, T, 8]
        theta = bitstack * (math.pi / 2) + G_F * (math.pi / 8)
        feats = torch.cat([torch.cos(theta / 2), torch.sin(theta / 2)], dim=-1)
        # feats is [B,T,16] — project first 8 via sin/cos pair mean
        pair = torch.stack([torch.cos(theta / 2), torch.sin(theta / 2)], dim=-1)
        packed = pair.mean(dim=-1)  # [B,T,8]
        return self.proj(packed)


class Block(nn.Module):
    def __init__(self, d_model: int, n_head: int, dropout: float):
        super().__init__()
        self.ln1 = nn.LayerNorm(d_model)
        self.attn = nn.MultiheadAttention(d_model, n_head, dropout=dropout, batch_first=True)
        self.ln2 = nn.LayerNorm(d_model)
        self.ff = nn.Sequential(
            nn.Linear(d_model, 4 * d_model),
            nn.GELU(),
            nn.Linear(4 * d_model, d_model),
            nn.Dropout(dropout),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        t = x.size(1)
        causal = torch.triu(torch.ones(t, t, device=x.device, dtype=torch.bool), diagonal=1)
        h = self.ln1(x)
        a, _ = self.attn(h, h, h, attn_mask=causal, need_weights=False)
        x = x + a
        x = x + self.ff(self.ln2(x))
        return x


class QFoundation(nn.Module):
    def __init__(
        self,
        vocab_size: int,
        d_model: int = 192,
        n_layer: int = 4,
        n_head: int = 4,
        block_size: int = 96,
        dropout: float = 0.1,
    ):
        super().__init__()
        self.block_size = block_size
        self.tok = nn.Embedding(vocab_size, d_model)
        self.pos = nn.Embedding(block_size, d_model)
        self.codex = CodexFeature(d_model)
        self.drop = nn.Dropout(dropout)
        self.blocks = nn.ModuleList([Block(d_model, n_head, dropout) for _ in range(n_layer)])
        self.ln = nn.LayerNorm(d_model)
        self.head = nn.Linear(d_model, vocab_size, bias=False)
        self.head.weight = self.tok.weight  # weight tying
        self.apply(self._init)

    def _init(self, m: nn.Module) -> None:
        if isinstance(m, nn.Linear):
            nn.init.normal_(m.weight, mean=0.0, std=0.02)
            if m.bias is not None:
                nn.init.zeros_(m.bias)
        elif isinstance(m, nn.Embedding):
            nn.init.normal_(m.weight, mean=0.0, std=0.02)

    def forward(self, idx: torch.Tensor, targets: torch.Tensor | None = None):
        b, t = idx.shape
        pos = torch.arange(0, t, device=idx.device)
        x = self.tok(idx) + self.pos(pos) + self.codex(idx)
        x = self.drop(x)
        for blk in self.blocks:
            x = blk(x)
        logits = self.head(self.ln(x))
        loss = None
        if targets is not None:
            loss = F.cross_entropy(logits.view(-1, logits.size(-1)), targets.view(-1), ignore_index=0)
        return logits, loss

    @torch.no_grad()
    def generate(self, idx: torch.Tensor, max_new: int = 64, temperature: float = 0.9, top_k: int = 40) -> torch.Tensor:
        self.eval()
        for _ in range(max_new):
            ctx = idx[:, -self.block_size :]
            logits, _ = self.forward(ctx)
            logits = logits[:, -1, :] / max(temperature, 1e-6)
            if top_k:
                v, _ = torch.topk(logits, min(top_k, logits.size(-1)))
                logits[logits < v[:, [-1]]] = -float("inf")
            probs = F.softmax(logits, dim=-1)
            nxt = torch.multinomial(probs, num_samples=1)
            idx = torch.cat([idx, nxt], dim=1)
        return idx
