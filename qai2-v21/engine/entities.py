"""Q Genesis entity + ESCORT job router.

NEXUS science · ORACLE philosophy · GENESIS learning · CODEX math
XOALPHA long-horizon agent · OPUS deep analysis
Jobs: qubit · neutron · kras · codex · agent · chat
Puter model hints map to free frontend models (no Google login).
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass


ENTITIES = ("NEXUS", "ORACLE", "GENESIS", "CODEX", "XOALPHA", "OPUS")
JOBS = ("qubit", "neutron", "kras", "codex", "agent", "chat")

ENTITY_MODELS = {
    "NEXUS": "gemini-2.0-flash",
    "ORACLE": "claude-sonnet-4-6",
    "GENESIS": "gpt-4o",
    "CODEX": "gpt-5-nano",
    "XOALPHA": "gpt-5-nano",
    "OPUS": "claude-sonnet-4-6",
}


@dataclass
class Route:
    entity: str
    job: str
    model: str
    reason: str

    def to_dict(self) -> dict:
        return {
            "entity": self.entity,
            "job": self.job,
            "model": self.model,
            "reason": self.reason,
        }


def classify_job(text: str) -> str:
    s = text.lower()
    if re.search(r"neutron|lifetime|bottle|beam|decay", s):
        return "neutron"
    if re.search(r"kras|nrf2|ligand|bind|drug|egfr|pdl1", s):
        return "kras"
    if re.search(r"codex|theta|encode|phase|q-token|qtoken", s):
        return "codex"
    if re.search(r"\bcode\b|debug|refactor|\bagent\b|xo alpha|ox alpha", s):
        return "agent"
    if re.search(r"qubit|ibm|quantum|circuit|knot|qasm|entangl|bell|torino", s):
        return "qubit"
    return "chat"


def classify_entity(text: str) -> tuple[str, str]:
    s = text.lower()
    if re.search(r"phi|conscious|meaning|ethic|why\b|soul", s):
        return "ORACLE", "philosophy/meaning cues"
    if re.search(r"analyze|compare|reason|plan|strategy|patent", s):
        return "OPUS", "deep-analysis cues"
    if re.search(r"\bcode\b|debug|refactor|\bagent\b|xo alpha|ox alpha", s):
        return "XOALPHA", "long-horizon agent cues"
    if re.search(r"theta|codex|proof|matrix|equation|bit|qasm|pi/", s):
        return "CODEX", "math/codex cues"
    if re.search(r"learn|teach|explain like|tutorial|beginner|gui|puter|modelife", s):
        return "GENESIS", "learning cues"
    if re.search(r"quantum|ibm|circuit|score|escort|molecule|error|neutron|kras|qubit", s):
        return "NEXUS", "science cues"
    return "GENESIS", "default learning route"


def route(text: str, entity_override: str | None = None) -> Route:
    job = classify_job(text)
    if entity_override and entity_override not in ("AUTO", "", None):
        entity, reason = entity_override, "manual override"
        if entity not in ENTITY_MODELS:
            entity, reason = classify_entity(text)
    else:
        entity, reason = classify_entity(text)
    return Route(entity=entity, job=job, model=ENTITY_MODELS[entity], reason=reason)


def neutron_lifetime(T: float) -> dict:
    kB = 8.617333262e-5
    E = [0.0, 0.023, 0.067, 0.089, 0.154]
    Z = sum(math.exp(-e / (kB * T * 1000)) for e in E)
    P = [math.exp(-e / (kB * T * 1000)) / Z for e in E]
    tau = sum(p * (1257.1 if i else 879.4) for i, p in enumerate(P))
    return {"T": T, "tau": round(tau, 2), "ground": round(P[0], 4)}


def kras_score(name: str) -> dict:
    s = sum(ord(c) for c in name)
    return {"bind": round(0.82 + (s % 17) / 100, 3), "off": round(0.04 + (s % 9) / 200, 3)}
