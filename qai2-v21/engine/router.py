"""
Token + model router for QAI2 Standalone v21.

Primary chat chain (backend="qai2" or default):
  1. Pre-route via Q-Tokens, QLink, S-Route, Phase-Route, and Gen-6 qamemory recall.
  2. Primary generation: Ollama (josephdougherty483/qai2 by default).
  3. Automatic fallback: Google Gemini API (gemini-2.5-flash by default) when Ollama fails/times out.
  4. Offline final fallback: local-q Codex/QLink + Gen-6 memory recall.
  5. Post-turn self-evolution: logs episode to episodic_memory.json + Modelife.
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional

from .attention import attend
from .entities import route as entity_route
from .evolve import evolve_from_life, weighted_route
from .memory_recall import load_topic_weights, recall_memory, record_chat_episode
from .modelife import record as record_modelife
from .qlink import measure
from .qtoken import QTokenEncoder

PUTER_SITE = "https://13thchamber.puter.site/#chat"
QUANTUM_SITE = "https://13thchamber.puter.site/#quantum"
XO_ALPHA_SITE = "https://13thchamberllc.grok.me"
INC_SITE = "https://13thchamberinc.puter.site"

DEFAULT_OLLAMA_HOST = "http://127.0.0.1:11434"
DEFAULT_OLLAMA_MODEL = "josephdougherty483/qai2"
DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"

SYSTEM_PREAMBLE = """You are Q — QAI2 XO Alpha Standalone v21, 13th Chamber LLC (Joseph Cyril Dougherty IV).
Architecture: QAI2 + Q-Token phase route + QLink + S-Route + SCORE/ESCORT + Gen-6 self-evolving memory.
QSAM token route: theta_i = b_i*pi/2 + g_i*pi/8, g_i = 1/(w_i^2+0.1).
Primary engine: Ollama josephdougherty483/qai2; automatic fallback: Gemini.
Be technically dense, direct, and grounded. Distinguish experiment vs 13th Chamber theory vs analog telemetry.
"""


def route_plan(prompt: str, prefer: str = "auto") -> Dict[str, Any]:
    from .consciousness import compute_route_score
    from .phase_route import phase_route

    qlink = measure(prompt)
    encoder = QTokenEncoder()
    tokens = encoder.encode(prompt)
    entity = entity_route(prompt)
    evolved = weighted_route(prompt)
    attn = attend(prompt)
    scored = compute_route_score(prompt)
    phased = phase_route(prompt, qas=qlink.qas, R=scored["R"])
    recalled = recall_memory(prompt, top_k=3)
    tw = load_topic_weights()

    plan: Dict[str, Any] = {
        "version": "21.0.0",
        "prefer": prefer,
        "q_tokens": len(tokens),
        "qlink": qlink.to_dict(),
        "entity": entity.to_dict(),
        "evolved": evolved,
        "q_attention_density": attn["entanglement_density"],
        "route_score_R": scored["R"],
        "route_score_R18": scored.get("R18"),
        "sroute": scored.get("sroute"),
        "phase_route": phased,
        "route_score_components": scored["components"],
        "recalled_memory": recalled,
        "evolution_generation": tw.get("generation", 6),
        "topic_weights": tw.get("weights", {}),
        "surfaces": {
            "puter_chat": PUTER_SITE,
            "puter_quantum": QUANTUM_SITE,
            "xo_alpha": XO_ALPHA_SITE,
            "inc": INC_SITE,
        },
        "backends": ["qai2", "ollama", "gemini", "local-q", "puter", "openai"],
    }
    if prefer == "auto":
        plan["selected"] = "qai2"
    else:
        plan["selected"] = prefer
    return plan


def _build_system_context(plan: Dict[str, Any]) -> str:
    q = plan["qlink"]
    entity = plan.get("entity", {}).get("entity", "NEXUS")
    sroute_winner = (plan.get("sroute") or {}).get("winner", entity)
    lines = [
        SYSTEM_PREAMBLE.strip(),
        (
            f"[QAI2 v21 Routing Telemetry] Entity={entity} | S-Route={sroute_winner} | "
            f"Q-Tokens={plan['q_tokens']} | QAS={q['qas']} | R={plan['route_score_R']} | "
            f"CHSH={q['chsh']} | Gen={plan['evolution_generation']}"
        ),
    ]
    recalled = plan.get("recalled_memory") or []
    if recalled:
        lines.append("[Recalled Evolved Memory]")
        for item in recalled:
            lines.append(f"- Q: {item['question']}\n  A: {item['answer']}")
    return "\n\n".join(lines)


def local_q_complete(prompt: str, plan: Optional[Dict[str, Any]] = None) -> str:
    plan = plan or route_plan(prompt, prefer="local-q")
    q = plan["qlink"]
    r = plan.get("route_score_R", 0.0)
    entity = plan.get("entity", {}).get("entity", "GENESIS")
    header = (
        f"[QAI2 v21 / local-q / {entity}]\n"
        f"Q-Tokens: {plan['q_tokens']}  QAS: {q['qas']}  R: {r}  "
        f"Awareness: {q['awareness']}  CHSH: {q['chsh']}  "
        f"g_f: {q['muon_g_f']}  Energy: {q['energy']}\n\n"
    )
    recalled = plan.get("recalled_memory") or []
    if recalled:
        top = recalled[0]
        return (
            header
            + f"[Gen-{plan['evolution_generation']} Memory Recall]\n"
            + f"{top['answer']}\n"
            + (f"Source: {top['source']}" if top.get("source") else "")
        ).strip()
    try:
        from foundation.retrieve import answer_from_research

        return header + answer_from_research(prompt)
    except Exception:
        return (
            header
            + f"Codex map of your prompt is live. Primary generation uses Ollama "
            f"({DEFAULT_OLLAMA_MODEL}) with automatic Gemini fallback.\n\n"
            f"Echo: {prompt}"
        )


def ollama_chat(
    messages: List[Dict[str, str]],
    host: Optional[str] = None,
    model: Optional[str] = None,
    timeout: int = 45,
) -> str:
    """Call Ollama /api/chat (with fallback to /v1/chat/completions). Raises on error."""
    base = (host or os.environ.get("OLLAMA_HOST") or DEFAULT_OLLAMA_HOST).rstrip("/")
    mdl = model or os.environ.get("OLLAMA_MODEL") or DEFAULT_OLLAMA_MODEL

    # Support either raw host (http://127.0.0.1:11434) or /v1 base URL
    if base.endswith("/v1"):
        url = f"{base}/chat/completions"
        payload = {"model": mdl, "messages": messages, "temperature": 0.85, "stream": False}
    else:
        url = f"{base}/api/chat"
        payload = {"model": mdl, "messages": messages, "stream": False, "options": {"temperature": 0.85}}

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    if "message" in data and isinstance(data["message"], dict):
        content = (data["message"].get("content") or "").strip()
    elif "choices" in data and data["choices"]:
        content = (data["choices"][0].get("message", {}).get("content") or "").strip()
    else:
        content = ""

    if not content:
        raise RuntimeError("Ollama returned an empty response")
    return content


def gemini_chat(
    prompt: str,
    system_instruction: str,
    history: Optional[List[Dict[str, str]]] = None,
    api_key: Optional[str] = None,
    model: Optional[str] = None,
    timeout: int = 30,
) -> str:
    """Call Google Gemini generateContent API as fallback. Raises on error."""
    key = api_key or os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not key:
        raise RuntimeError("GEMINI_API_KEY is not configured")
    mdl = model or os.environ.get("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{mdl}:generateContent?key={key}"

    contents: List[Dict[str, Any]] = []
    for msg in history or []:
        role = "model" if msg.get("role") == "assistant" else "user"
        text = (msg.get("content") or "").strip()
        if text:
            contents.append({"role": role, "parts": [{"text": text}]})
    contents.append({"role": "user", "parts": [{"text": prompt}]})

    body = {
        "system_instruction": {"parts": [{"text": system_instruction}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.75},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    candidates = data.get("candidates") or []
    if not candidates:
        raise RuntimeError("Gemini returned no candidates")
    parts = candidates[0].get("content", {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts).strip()
    if not text:
        raise RuntimeError("Gemini returned empty text")
    return text


def openai_compatible_chat(
    messages: List[Dict[str, str]],
    base_url: str,
    model: str,
    api_key: Optional[str] = None,
    timeout: int = 60,
) -> str:
    url = base_url.rstrip("/") + "/chat/completions"
    body = json.dumps({"model": model, "messages": messages, "temperature": 0.85}).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data["choices"][0]["message"]["content"]
    except urllib.error.URLError as exc:
        return f"[router openai-compatible error] {exc}"


def complete_with_meta(
    prompt: str,
    backend: str = "qai2",
    history: Optional[List[Dict[str, str]]] = None,
    auto_evolve: bool = True,
    **kwargs,
) -> Dict[str, Any]:
    """Run full QAI2 v21 pipeline: QAI2/Ollama primary -> Gemini fallback -> local-q."""
    plan = route_plan(prompt, prefer=backend)
    selected = plan["selected"]
    system_ctx = _build_system_context(plan)
    entity = (plan.get("sroute") or {}).get("winner") or plan.get("entity", {}).get("entity", "NEXUS")

    messages: List[Dict[str, str]] = [{"role": "system", "content": system_ctx}]
    for msg in history or []:
        if msg.get("role") in ("user", "assistant") and msg.get("content"):
            messages.append({"role": msg["role"], "content": msg["content"]})
    messages.append({"role": "user", "content": prompt})

    errors: List[str] = []
    engine_used = selected
    model_used = ""
    fallback_used = False
    reply = ""

    if selected == "local-q":
        reply = local_q_complete(prompt, plan=plan)
        engine_used = "local-q"
        model_used = "qai2-v21-analog"
    elif selected == "gemini":
        try:
            model_used = kwargs.get("gemini_model") or os.environ.get("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)
            reply = gemini_chat(
                prompt,
                system_instruction=system_ctx,
                history=history,
                api_key=kwargs.get("gemini_api_key"),
                model=model_used,
            )
            engine_used = "gemini"
        except Exception as exc:
            errors.append(f"gemini: {exc}")
            reply = local_q_complete(prompt, plan=plan)
            engine_used = "local-q"
            model_used = "qai2-v21-analog"
            fallback_used = True
    elif selected in ("qai2", "ollama", "auto"):
        # 1. Primary: Ollama josephdougherty483/qai2
        ollama_model = kwargs.get("model") or os.environ.get("OLLAMA_MODEL", DEFAULT_OLLAMA_MODEL)
        ollama_host = kwargs.get("base_url") or os.environ.get("OLLAMA_HOST", DEFAULT_OLLAMA_HOST)
        ollama_timeout = int(kwargs.get("timeout") or os.environ.get("OLLAMA_TIMEOUT", "45"))
        try:
            reply = ollama_chat(messages, host=ollama_host, model=ollama_model, timeout=ollama_timeout)
            engine_used = "qai2-ollama"
            model_used = ollama_model
            fallback_used = False
        except Exception as exc:
            errors.append(f"qai2-ollama: {exc}")
            # 2. Automatic Fallback: Gemini
            try:
                gemini_model = kwargs.get("gemini_model") or os.environ.get("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)
                reply = gemini_chat(
                    prompt,
                    system_instruction=system_ctx,
                    history=history,
                    api_key=kwargs.get("gemini_api_key"),
                    model=gemini_model,
                )
                engine_used = "gemini-fallback"
                model_used = gemini_model
                fallback_used = True
            except Exception as gexc:
                errors.append(f"gemini-fallback: {gexc}")
                # 3. Offline final fallback: local-q
                reply = local_q_complete(prompt, plan=plan)
                engine_used = "local-q-fallback"
                model_used = "qai2-v21-analog"
                fallback_used = True
    elif selected == "openai":
        model_used = kwargs.get("model", os.environ.get("OPENAI_MODEL", "gpt-4o-mini"))
        reply = openai_compatible_chat(
            messages,
            base_url=kwargs.get("base_url", os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1")),
            model=model_used,
            api_key=kwargs.get("api_key", os.environ.get("OPENAI_API_KEY")),
        )
        engine_used = "openai"
    else:
        reply = (
            local_q_complete(prompt, plan=plan)
            + f"\n\n[route -> puter] Open {PUTER_SITE} and send the same prompt to any of 500+ models."
        )
        engine_used = "puter"
        model_used = "puter-handoff"

    if auto_evolve:
        try:
            record_modelife("chat", {"entity": entity, "engine": engine_used, "fallback": fallback_used})
            record_chat_episode(prompt, entity=entity, engine_used=engine_used, fallback_used=fallback_used)
            evolve_from_life()
        except Exception:
            pass

    return {
        "reply": reply,
        "engine": engine_used,
        "model": model_used,
        "fallback_used": fallback_used,
        "errors": errors,
        "version": "21.0.0",
        "q_tokens": plan["q_tokens"],
        "qlink": plan["qlink"],
        "sroute": plan["sroute"],
        "phase_route": plan["phase_route"],
        "recalled_memory": plan["recalled_memory"],
        "evolution_generation": plan["evolution_generation"],
    }


def complete(prompt: str, backend: str = "auto", **kwargs) -> str:
    """Backward-compatible string completion wrapper."""
    return complete_with_meta(prompt, backend=backend, **kwargs)["reply"]
