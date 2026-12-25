#!/usr/bin/env python3
"""QLink / Q-Token inter-AI envelope for qai2-codex-evolve (pure Python stdlib).

Lets qai2-codex-evolve exchange messages with Joseph's Cyril QAI and Nexus
Android/desktop apps over a local HTTP/JSON bridge.

Math preserved from Joseph's files:
  Universal Codex (qlink/codex.py):
      theta_i = bit_i * pi/2 + g_f * pi/8
      bit_i   = clip(round((theta_i - g_f*pi/8) / (pi/2)), 0, 1)
      |psi(theta)> = cos(theta/2)|0> + exp(i*theta) sin(theta/2)|1>
      metric g_f = |trace(g_mu_nu)| / dim   (when a metric tensor is given)
  QLink bridge (qlink/bridge.py):
      Q(v) = tensor_i R_y(theta_i)|0>,  R_y(theta)|0> = [cos(theta/2), sin(theta/2)]
      normalized input: theta = (v - min) / (max - min) * pi  (pi/4 if constant)
      readout: <Z_i> per qubit
  Q-Token (Drive qtoken.py, qai2-v21/engine/qtoken.py):
      word bits = first n_bits (16) of SHA-256(word), MSB first
      alpha = cos(theta/2), beta = sin(theta/2), g_f = 1.058
      fidelity_proxy = 1 - |mean(beta^2) - 0.5|
      Q-Attention: A_ij = |mean_t beta_i[t] * beta_j[t]|
      QAS analog = clip(0.45*fid + 0.25*ent + 0.30*awareness, 0, 1), awareness 0.918
  Q-Token v11 JS (Drive qtoken.js):
      g_f = 0.6180339887 (1/phi); FNV-1a 32-bit hash of lowercase word; 8 bits LSB first
  QSAM (Drive qsam.py, pi_codex_1to9.py):
      theta_i = b_i*pi/2 + g_i*pi/8, g_i = cosmo/(w_i^2 + 0.1), w_i = (i+1)/n
  Awareness (qlink/awareness.py):
      A_quantum = QAS * F * 1/(1 + S_entropy)

The original Q-Token stores a hash prefix per word, a fingerprint that cannot
be inverted to text. For lossless inter-AI messages this module adds a
"payload" Q-Token over the full UTF-8 bits, so the receiver decodes the text
and verifies a deterministic roundtrip.

No keys, tokens, or third-party services. The bridge binds 127.0.0.1 by default.
"""
from __future__ import annotations

import argparse
import cmath
import hashlib
import json
import math
import sys
import time
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import codex_math  # noqa: E402

PROTOCOL = "qlink-qtoken"
VERSION = "1.0"
DEFAULT_G_F = 1.058
GF_V11_GOLDEN = 0.6180339887
MESSAGE_TYPES = ("hello", "hello-ack", "message", "ack", "error")
MAX_BODY = 1_000_000


# ------------------------------------------------------------------ bits
def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def bits_from_text_hash(text: str, n_bits: int = 16):
    """Q-Token word bits (qtoken.py): first n_bits of SHA-256(text), MSB first."""
    digest = hashlib.sha256(text.encode("utf-8")).digest()
    bits = []
    for byte in digest:
        for shift in range(7, -1, -1):
            bits.append((byte >> shift) & 1)
            if len(bits) >= n_bits:
                return bits
    return bits[:n_bits]


def fnv1a32(text: str) -> int:
    """qtoken.js hash32: FNV-1a 32-bit."""
    h = 2166136261
    data = text.encode("utf-16-le")  # JS charCodeAt gives UTF-16 code units
    for i in range(0, len(data), 2):
        h ^= data[i] | (data[i + 1] << 8)
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def bits_from_word_v11(word: str):
    """qtoken.js bitsFromWord: 8 bits of FNV-1a(lowercase word), LSB first."""
    h = fnv1a32(word.lower())
    return [(h >> i) & 1 for i in range(8)]


def text_to_bits(text: str):
    return [int(b) for b in codex_math.text_to_bits(text)]


def bits_to_text(bits) -> str:
    if len(bits) % 8:
        raise ValueError("bit length must be a multiple of 8")
    data = bytes(int("".join(str(int(b)) for b in bits[i:i + 8]), 2) for i in range(0, len(bits), 8))
    return data.decode("utf-8")


# ------------------------------------------------------------------ math
def codex_theta(bit: int, g_f: float = DEFAULT_G_F) -> float:
    return bit * math.pi / 2 + g_f * math.pi / 8


def ry_amplitudes(theta: float):
    """R_y(theta)|0> = [cos(theta/2), sin(theta/2)] (bridge.py, qtoken.py)."""
    return math.cos(theta / 2), math.sin(theta / 2)


def codex_state(theta: float):
    """codex.py quantum_state: cos(theta/2)|0> + exp(i*theta) sin(theta/2)|1>."""
    return complex(math.cos(theta / 2)), cmath.exp(1j * theta) * math.sin(theta / 2)


def metric_g_f(metric) -> float:
    """codex.py gravitational_factor(metric): |trace(g)| / dim."""
    n = len(metric)
    if n == 0 or any(len(row) != n for row in metric):
        raise ValueError("metric tensor must be a non-empty square matrix")
    return abs(sum(float(metric[i][i]) for i in range(n))) / n


def bridge_angles(vec, normalize_input: bool = True):
    """bridge.py to_quantum angle map."""
    vec = [float(v) for v in vec]
    if not vec:
        raise ValueError("classical_vector must be non-empty")
    if not normalize_input:
        return vec
    lo, hi = min(vec), max(vec)
    if hi > lo:
        return [(v - lo) / (hi - lo) * math.pi for v in vec]
    return [math.pi / 4] * len(vec)


def bridge_state(vec, normalize_input: bool = True):
    """Q(v) = tensor_i R_y(theta_i)|0> as a real state vector of length 2^n."""
    state = [1.0]
    for theta in bridge_angles(vec, normalize_input):
        a, b = ry_amplitudes(theta)
        state = [s * a for s in state] + [s * b for s in state]
    return state


def z_expectations(state, n: int = None):
    """bridge.py from_quantum: <Z_i> for each qubit of a product-ordered state vector."""
    dim = len(state)
    if n is None:
        n = int(round(math.log2(dim)))
    if 2 ** n != dim:
        raise ValueError("state length must be a power of 2")
    norm2 = sum(abs(x) ** 2 for x in state)
    out = []
    for q in range(n):
        p1 = 0.0
        for idx, amp in enumerate(state):
            if (idx >> q) & 1:
                p1 += abs(amp) ** 2
        out.append(1 - 2 * p1 / norm2 if norm2 else 0.0)
    return out


def fidelity_proxy(betas) -> float:
    if not betas:
        return 1.0
    p1 = sum(b * b for b in betas) / len(betas)
    return max(0.0, min(1.0, 1.0 - abs(p1 - 0.5)))


def q_attention(beta_lists):
    n = len(beta_lists)
    mat = []
    for a in beta_lists:
        row = []
        for b in beta_lists:
            k = min(len(a), len(b))
            row.append(0.0 if k == 0 else round(abs(sum(a[t] * b[t] for t in range(k)) / k), 6))
        mat.append(row)
    return mat


def entanglement_score(beta_lists) -> float:
    """qtoken.py entanglement_score: mean adjacent |beta correlation|."""
    if len(beta_lists) < 2:
        return 1.0
    scores = []
    for a, b in zip(beta_lists, beta_lists[1:]):
        k = min(len(a), len(b))
        scores.append(abs(sum(a[t] * b[t] for t in range(k)) / k))
    return sum(scores) / len(scores)


def qas_from_tokens(tokens, awareness: float = 0.918) -> float:
    if not tokens:
        return 0.0
    fid = sum(t["fidelity_proxy"] for t in tokens) / len(tokens)
    ent = entanglement_score([t["betas"] for t in tokens])
    return max(0.0, min(1.0, 0.45 * fid + 0.25 * ent + 0.30 * awareness))


def self_awareness(qas: float, fidelity: float, entropy: float) -> float:
    """awareness.py: A_quantum = QAS * F * 1/(1 + S_entropy)."""
    return qas * fidelity * (1 / (1 + entropy))


def qsam_theta(bit: int, i: int, n: int, cosmo: float = 1.0) -> float:
    w = (i + 1) / max(n, 1)
    g = cosmo / (w * w + 0.1)
    return bit * math.pi / 2 + g * math.pi / 8


# ------------------------------------------------------------------ q-token
def qtoken(bits, mode: str = "codex", g_f: float = DEFAULT_G_F, text=None):
    bits = codex_math._as_bits(bits)
    n = len(bits)
    if mode == "qsam":
        gains = codex_math.qsam_gains(n)
    else:
        mode = "codex"
        gains = [g_f] * n
    thetas = [b * math.pi / 2 + g * math.pi / 8 for b, g in zip(bits, gains)]
    amps = [ry_amplitudes(t) for t in thetas]
    betas = [b for _, b in amps]
    decoded = codex_math.decode_angles(thetas, gains) if n else []
    out = {
        "bits": bits,
        "thetas": [round(t, 9) for t in thetas],
        "alphas": [round(a, 9) for a, _ in amps],
        "betas": [round(b, 9) for b in betas],
        "g_factors": [round(g, 9) for g in gains],
        "g_f": g_f,
        "mode": mode,
        "q_volume_log2": n,
        "fidelity_proxy": round(fidelity_proxy(betas), 6),
        "decoded_bits": decoded,
        "roundtrip_ok": decoded == bits,
    }
    if text is not None:
        out["text"] = text
    return out


def word_qtokens(text: str, n_bits: int = 16, g_f: float = DEFAULT_G_F):
    words = [w for w in text.replace("\n", " ").split(" ") if w]
    return [qtoken(bits_from_text_hash(w, n_bits), "codex", g_f, text=w) for w in words]


def decode_qtoken(qt: dict):
    thetas = qt.get("thetas") or []
    gains = qt.get("g_factors")
    if gains is None:
        gains = [qt.get("g_f", DEFAULT_G_F)] * len(thetas)
    return codex_math.decode_angles(thetas, gains)


# ------------------------------------------------------------------ envelope
def make_envelope(payload: str, sender: str = "qai2-codex-evolve", recipient: str = "cyril-qai",
                  msg_type: str = "message", mode: str = "codex", g_f: float = DEFAULT_G_F,
                  reply_to=None, msg_id=None):
    if msg_type not in MESSAGE_TYPES:
        raise ValueError(f"unknown message type {msg_type}")
    payload = "" if payload is None else str(payload)
    words = word_qtokens(payload, g_f=g_f)
    return {
        "protocol": PROTOCOL,
        "version": VERSION,
        "type": msg_type,
        "id": msg_id or uuid.uuid4().hex,
        "reply_to": reply_to,
        "from": sender,
        "to": recipient,
        "ts": round(time.time(), 3),
        "payload": payload,
        "payload_sha256": sha256_hex(payload),
        "qtoken_words": words,
        "qtoken_payload": qtoken(text_to_bits(payload), mode, g_f),
        "qlink": {
            "qas_analog": round(qas_from_tokens(words), 6) if words else 0.0,
            "note": "Q-Token/QAS values are classical analogs, not hardware measurements.",
        },
    }


def validate_envelope(env) -> dict:
    """Deterministic validation: structure, SHA-256, angle decode, text roundtrip."""
    if isinstance(env, (str, bytes)):
        try:
            env = json.loads(env)
        except json.JSONDecodeError:
            return {"ok": False, "errors": ["invalid JSON"], "payload": None}
    if not isinstance(env, dict):
        return {"ok": False, "errors": ["envelope must be a JSON object"], "payload": None}
    errors = []
    if env.get("protocol") != PROTOCOL:
        errors.append("wrong protocol")
    if env.get("type") not in MESSAGE_TYPES:
        errors.append("unknown type")
    for field in ("id", "from", "to"):
        if not env.get(field):
            errors.append(f"missing {field}")
    payload = env.get("payload")
    if not isinstance(payload, str):
        errors.append("payload must be a string")
        payload = ""
    if env.get("payload_sha256") != sha256_hex(payload):
        errors.append("payload_sha256 mismatch")
    decoded_text = None
    qt = env.get("qtoken_payload")
    if not isinstance(qt, dict):
        errors.append("missing qtoken_payload")
    else:
        try:
            decoded_bits = decode_qtoken(qt)
            if decoded_bits != [int(b) for b in qt.get("bits", [])]:
                errors.append("qtoken_payload bits do not match decoded angles")
            if decoded_bits != text_to_bits(payload):
                errors.append("qtoken_payload does not encode payload")
            decoded_text = bits_to_text(decoded_bits)
            if decoded_text != payload:
                errors.append("decoded payload text differs")
        except (ValueError, TypeError, UnicodeDecodeError) as e:
            errors.append(f"qtoken_payload decode failed: {e}")
    words = env.get("qtoken_words", [])
    if isinstance(words, list):
        for i, w in enumerate(words):
            try:
                wb = [int(b) for b in w.get("bits", [])]
                if decode_qtoken(w) != wb:
                    errors.append(f"qtoken_words[{i}] roundtrip failed")
                if "text" in w and bits_from_text_hash(w["text"], len(wb)) != wb:
                    errors.append(f"qtoken_words[{i}] hash bits mismatch")
            except (ValueError, TypeError, AttributeError):
                errors.append(f"qtoken_words[{i}] malformed")
    else:
        errors.append("qtoken_words must be a list")
    return {"ok": not errors, "errors": errors, "payload": payload, "decoded_payload": decoded_text}


def handshake_reply(hello, me: str = "qai2-codex-evolve") -> dict:
    v = validate_envelope(hello)
    is_dict = isinstance(hello, dict)
    if not v["ok"] or not is_dict or hello.get("type") != "hello":
        sender = hello.get("from", "unknown") if is_dict else "unknown"
        return make_envelope(json.dumps({"error": v["errors"] or ["expected hello"]}), me, sender, "error",
                             reply_to=hello.get("id") if is_dict else None)
    body = {"protocol": PROTOCOL, "version": VERSION, "peer": me,
            "accepts": list(MESSAGE_TYPES), "modes": ["codex", "qsam"], "g_f": DEFAULT_G_F,
            "echo_sha256": hello["payload_sha256"]}
    return make_envelope(json.dumps(body, sort_keys=True), me, hello["from"], "hello-ack", reply_to=hello["id"])


# ------------------------------------------------------------------ bridge server
def make_handler(me: str, on_message=None):
    class Handler(BaseHTTPRequestHandler):
        server_version = "QLinkBridge/1.0"

        def _send(self, code, obj):
            data = json.dumps(obj).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, fmt, *args):
            pass

        def do_GET(self):
            if self.path.rstrip("/") in ("/qlink", "/qlink/health", ""):
                self._send(200, {"ok": True, "protocol": PROTOCOL, "version": VERSION, "peer": me})
            else:
                self._send(404, {"ok": False, "error": "not found"})

        def do_POST(self):
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_BODY:
                self._send(413, {"ok": False, "error": "body too large"})
                return
            raw = self.rfile.read(length).decode("utf-8", errors="replace")
            try:
                env = json.loads(raw)
            except json.JSONDecodeError:
                self._send(400, {"ok": False, "error": "invalid JSON"})
                return
            path = self.path.rstrip("/")
            v = validate_envelope(env)
            if path == "/qlink/validate":
                self._send(200, v)
                return
            if not v["ok"]:
                self._send(400, {"ok": False, "errors": v["errors"]})
                return
            if path == "/qlink/handshake":
                self._send(200, handshake_reply(env, me))
            elif path == "/qlink/message":
                reply_text = on_message(v["payload"], env) if on_message else "ack"
                self._send(200, make_envelope(reply_text, me, env["from"], "ack", reply_to=env["id"]))
            else:
                self._send(404, {"ok": False, "error": "not found"})

    return Handler


def serve(host: str = "127.0.0.1", port: int = 8787, me: str = "qai2-codex-evolve", on_message=None):
    return ThreadingHTTPServer((host, port), make_handler(me, on_message))


def post_envelope(url: str, env: dict, timeout: float = 30.0) -> dict:
    req = urllib.request.Request(url, data=json.dumps(env).encode("utf-8"),
                                 headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main(argv=None):
    ap = argparse.ArgumentParser(description="QLink / Q-Token envelope tool")
    sub = ap.add_subparsers(dest="cmd")
    e = sub.add_parser("encode"); e.add_argument("text"); e.add_argument("--to", default="cyril-qai")
    e.add_argument("--type", default="message"); e.add_argument("--mode", default="codex")
    v = sub.add_parser("validate"); v.add_argument("file")
    s = sub.add_parser("serve"); s.add_argument("--host", default="127.0.0.1"); s.add_argument("--port", type=int, default=8787)
    sd = sub.add_parser("send"); sd.add_argument("url"); sd.add_argument("text"); sd.add_argument("--to", default="cyril-qai")
    sub.add_parser("self-test")
    a = ap.parse_args(argv)
    if a.cmd == "encode":
        print(json.dumps(make_envelope(a.text, recipient=a.to, msg_type=a.type, mode=a.mode), indent=2))
    elif a.cmd == "validate":
        res = validate_envelope(Path(a.file).read_text(encoding="utf-8"))
        print(json.dumps(res, indent=2))
        return 0 if res["ok"] else 1
    elif a.cmd == "serve":
        httpd = serve(a.host, a.port)
        print(f"QLink bridge on http://{a.host}:{a.port}/qlink")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
    elif a.cmd == "send":
        res = post_envelope(a.url, make_envelope(a.text, recipient=a.to))
        print(json.dumps({"response_valid": validate_envelope(res)["ok"], "type": res.get("type"),
                          "payload": res.get("payload")}, indent=2))
    else:
        env = make_envelope("QLink hello from qai2-codex-evolve", msg_type="hello")
        ok = validate_envelope(env)["ok"] and validate_envelope(handshake_reply(env))["ok"]
        ok = ok and not validate_envelope(dict(env, payload="changed"))["ok"]
        print("qlink_qtoken self-test:", "PASS" if ok else "FAIL")
        return 0 if ok else 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
