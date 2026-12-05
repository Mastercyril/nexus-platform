#!/usr/bin/env python3
"""OpenAI-compatible + Nexus /api/chat server for QAI2 Standalone v21."""
from __future__ import annotations

import json
import os
import sys
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from engine.attention import attend
from engine.consciousness import compute_route_score, snapshot, tick
from engine.evolve import evolve_from_life
from engine.memory_recall import learn_qa, load_topic_weights
from engine.modelife import record
from engine.qlink import measure
from engine.qtoken import QTokenEncoder
from engine.router import (
    DEFAULT_GEMINI_MODEL,
    DEFAULT_OLLAMA_MODEL,
    SYSTEM_PREAMBLE,
    complete_with_meta,
    route_plan,
)
from engine.trainer import train

GUI = ROOT / "gui" / "index.html"
PUTER_INDEX = ROOT / "puter" / "index.html"
QTOKEN_JS = ROOT / "js" / "qtoken.js"


class Handler(BaseHTTPRequestHandler):
    def _json(self, code: int, payload: dict) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _bytes(self, code: int, body: bytes, ctype: str) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path in ("/", "/gui", "/index.html"):
            self._bytes(200, GUI.read_bytes(), "text/html; charset=utf-8")
            return
        if path in ("/puter", "/puter/index.html"):
            target = PUTER_INDEX if PUTER_INDEX.exists() else GUI
            self._bytes(200, target.read_bytes(), "text/html; charset=utf-8")
            return
        if path in ("/js/qtoken.js", "/qtoken.js"):
            self._bytes(200, QTOKEN_JS.read_bytes(), "application/javascript; charset=utf-8")
            return
        if path in ("/health", "/api/health"):
            tw = load_topic_weights()
            self._json(
                200,
                {
                    "ok": True,
                    "name": "qai2-standalone-v21",
                    "version": "21.0.0",
                    "primary_engine": os.environ.get("OLLAMA_MODEL", DEFAULT_OLLAMA_MODEL),
                    "fallback_engine": os.environ.get("GEMINI_MODEL", DEFAULT_GEMINI_MODEL),
                    "gemini_fallback_configured": bool(
                        os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
                    ),
                    "evolution_generation": tw.get("generation", 6),
                    "ibm_live": False,
                    "consciousness": snapshot(),
                },
            )
            return
        if path == "/v1/models":
            self._json(
                200,
                {
                    "object": "list",
                    "data": [
                        {"id": "qai2-v21", "object": "model", "owned_by": "13th-chamber"},
                        {"id": DEFAULT_OLLAMA_MODEL, "object": "model", "owned_by": "13th-chamber"},
                        {"id": "local-q", "object": "model", "owned_by": "13th-chamber"},
                    ],
                },
            )
            return
        if path == "/v1/consciousness":
            self._json(200, snapshot())
            return
        self._json(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length else b"{}"
        try:
            body = json.loads(raw.decode("utf-8") or "{}")
        except json.JSONDecodeError:
            self._json(400, {"error": "invalid json"})
            return
        path = urlparse(self.path).path

        if path in ("/api/chat", "/v1/chat/completions", "/chat/completions"):
            messages = body.get("messages") or []
            history = []
            user = body.get("prompt") or body.get("message") or ""
            for m in messages:
                role = m.get("role")
                content = m.get("content") or ""
                if role == "user":
                    user = content
                if role in ("user", "assistant") and content:
                    history.append({"role": role, "content": content})
            if history and history[-1]["role"] == "user" and history[-1]["content"] == user:
                history = history[:-1]

            backend = body.get("backend") or "qai2"
            res = complete_with_meta(user, backend=backend, history=history)

            if path == "/api/chat":
                self._json(200, res)
                return

            self._json(
                200,
                {
                    "id": f"chatcmpl-{uuid.uuid4().hex[:12]}",
                    "object": "chat.completion",
                    "created": int(time.time()),
                    "model": res["model"] or body.get("model") or "qai2-v21",
                    "engine": res["engine"],
                    "fallback_used": res["fallback_used"],
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": res["reply"],
                                "qlink": res["qlink"],
                                "sroute": res["sroute"],
                                "phase_route": res["phase_route"],
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
                    "system": SYSTEM_PREAMBLE[:120],
                },
            )
            return

        if path == "/v1/learn":
            q_text = (body.get("question") or "").strip()
            a_text = (body.get("answer") or "").strip()
            if not q_text or not a_text:
                self._json(400, {"error": "question and answer are required"})
                return
            out = learn_qa(
                q_text,
                a_text,
                source=body.get("source") or "qai2-v21-api",
                topic=body.get("topic") or "QUANTUM",
            )
            self._json(200, out)
            return

        if path == "/v1/route":
            self._json(200, route_plan(body.get("prompt") or "", prefer=body.get("prefer") or "auto"))
            return
        if path == "/v1/train":
            seconds = float(body.get("seconds") or 1.5)
            result = train(seconds=seconds)
            record("train", {"steps": result.get("steps"), "gate": result.get("score_escort_gate")})
            self._json(200, result)
            return
        if path == "/v1/encode":
            mode = body.get("mode") or "codex"
            prompt = body.get("prompt") or body.get("text") or "1011"
            enc = QTokenEncoder(mode=mode)
            if all(ch in "01" for ch in str(prompt).replace(" ", "")) and any(ch in "01" for ch in str(prompt)):
                tok = enc.encode_bits(str(prompt))
                tokens = [tok]
            else:
                tokens = enc.encode(str(prompt))
            payload = {
                "mode": mode,
                "tokens": [t.to_dict() for t in tokens],
                "qasm": tokens[0].to_qasm() if tokens else "",
                "ibm_live": False,
            }
            record("encode", {"mode": mode, "n": len(tokens)})
            self._json(200, payload)
            return
        if path == "/v1/evolve":
            self._json(200, evolve_from_life())
            return
        if path == "/v1/attention":
            self._json(200, attend(body.get("prompt") or body.get("text") or ""))
            return
        if path == "/v1/score":
            prompt = body.get("prompt") or body.get("text") or ""
            scored = compute_route_score(prompt)
            record("score", {"R": scored["R"], "entity": scored["components"]["entity"]})
            self._json(200, scored)
            return
        if path == "/v1/consciousness":
            prompt = body.get("prompt") or body.get("text") or ""
            if prompt:
                out = tick(prompt, note=body.get("note") or "")
                record("consciousness", {"R": out["score"]["R"]})
                self._json(200, out)
            else:
                self._json(200, snapshot())
            return
        if path in ("/v1/foundation/completions", "/v1/foundation"):
            prompt = body.get("prompt") or body.get("text") or ""
            payload = {"prompt": prompt}
            try:
                from foundation.retrieve import answer_from_research

                payload["research"] = answer_from_research(prompt)
            except Exception as exc:
                payload["research"] = str(exc)
            try:
                from foundation.generate import generate as fm_generate

                payload["decoder"] = fm_generate(prompt, max_new=48)
            except Exception as exc:
                payload["decoder"] = {"error": str(exc), "note": "checkpoint missing or torch failed"}
            record("foundation", {"prompt": prompt[:80]})
            self._json(200, payload)
            return
        self._json(404, {"error": "not found"})

    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main() -> None:
    host = os.environ.get("QAI2_HOST", "0.0.0.0")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get("PORT", "8787"))
    httpd = ThreadingHTTPServer((host, port), Handler)
    print(f"QAI2 XO Alpha Standalone v21 -> http://{host}:{port}")
    print("  GET  /health, /api/health")
    print("  POST /api/chat, /v1/chat/completions  (QAI2 Ollama primary -> Gemini fallback -> local-q)")
    print("  POST /v1/learn /v1/evolve /v1/route /v1/encode /v1/score /v1/consciousness /v1/train")
    httpd.serve_forever()


if __name__ == "__main__":
    main()
