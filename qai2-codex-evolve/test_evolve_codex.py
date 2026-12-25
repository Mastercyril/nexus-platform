#!/usr/bin/env python3
"""Unit tests for the qai2-codex-evolve package. Run: python -m unittest -v test_evolve_codex"""
from __future__ import annotations

import cmath
import hashlib
import json
import math
import os
import sys
import time
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import codex_math  # noqa: E402
import evolve_codex as ev  # noqa: E402
import qlink_qtoken as ql  # noqa: E402

MODELFILE = HERE.parent / "modelfiles" / "Modelfile.qai2-codex-evolve"
BANNED = ["puter", "tavus", "hugging face", "huggingface", "chatterbox", "openai", "gemini", "anthropic", "claude"]
PACKAGE_FILES = [
    MODELFILE,
    HERE / "codex_math.py",
    HERE / "evolve_codex.py",
    HERE / "qlink_qtoken.py",
    HERE / "QLINK_PROTOCOL.md",
    HERE / "README.md",
    HERE / "build-qai2-codex.ps1",
    HERE / "build-qai2-codex.sh",
    HERE / "knowledge" / "universal_codex_notes.md",
    HERE / "runtime_v22" / "__init__.py",
    HERE / "runtime_v22" / "claim_ceiling_memory.py",
    HERE / "runtime_v22" / "negentropy_router.py",
    HERE / "quantum_utils" / "decode_job_results.py",
]


class ModelfileTests(unittest.TestCase):
    def test_from_qai2(self):
        text = MODELFILE.read_text(encoding="utf-8")
        froms = [l.strip() for l in text.splitlines() if l.strip().upper().startswith("FROM ")]
        self.assertEqual(froms, ["FROM josephdougherty483/qai2"])
        self.assertIn('SYSTEM """', text)
        self.assertEqual(text.count('"""'), 2)
        self.assertIn("simple everyday conversation", text)
        self.assertIn("No greeting is necessary", text)
        self.assertIn("Symbols: h e l l o", text)
        self.assertIn('MESSAGE user Hello', text)
        self.assertIn("MESSAGE user How are you?", text)
        self.assertIn("MESSAGE user 17 * 23", text)

    def test_formulas_present(self):
        text = MODELFILE.read_text(encoding="utf-8")
        for needle in ["theta_i = bit_i * pi/2 + g_f * pi/8", "g_i = 1 / (w_i^2 + 0.1)", "Sun -> 3, Mercury -> 1, Venus -> 4",
                       "Delta_41(t) = -t + 3 - t^-1", "Fibonacci", "QLink", "Q-Token", "[VERIFIED MEMORY]",
                       "low-confidence or unsupported", "locally by default"]:
            self.assertIn(needle, text, needle)

    def test_no_third_party_branding(self):
        for f in PACKAGE_FILES:
            low = f.read_text(encoding="utf-8").lower()
            for b in BANNED:
                self.assertNotIn(b, low, f"{b} found in {f.name}")

    def test_no_secret_material(self):
        for f in PACKAGE_FILES:
            self.assertFalse(ev.looks_secret(f.read_text(encoding="utf-8")), f.name)


class CodexMathTests(unittest.TestCase):
    PATTERNS = ["0", "1", "01", "10", "010110", "11110000", "0" * 64, "1" * 64,
                codex_math.text_to_bits("QLink Q-Token"), codex_math.text_to_bits("π codex ✓")]

    def test_codex_roundtrip(self):
        for p in self.PATTERNS:
            for g in (1.058, 1.0, 0.6180339887, 0.0, -1.5):
                r = codex_math.roundtrip_report(p, "codex", g)
                self.assertTrue(r["roundtrip_ok"], (p, g))

    def test_codex_formula_exact(self):
        th = codex_math.codex_encode("01", 1.058)
        self.assertAlmostEqual(th[0], 1.058 * math.pi / 8, places=12)
        self.assertAlmostEqual(th[1], math.pi / 2 + 1.058 * math.pi / 8, places=12)

    def test_qsam_roundtrip_and_weights(self):
        for p in self.PATTERNS:
            self.assertTrue(codex_math.roundtrip_report(p, "qsam")["roundtrip_ok"], p)
        g = codex_math.qsam_gains(4)
        for i in range(4):
            w = (i + 1) / 4
            self.assertAlmostEqual(g[i], 1 / (w * w + 0.1), places=12)
        th, gains = codex_math.qsam_encode("10")
        self.assertAlmostEqual(th[0], math.pi / 2 + gains[0] * math.pi / 8, places=12)

    def test_pi_digits_and_mapper(self):
        self.assertEqual(codex_math.pi_digits(50), codex_math.PI_REFERENCE_PREFIX[:50])
        m = codex_math.pi_digit_map(["Sun", "Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn"])
        self.assertEqual([r["pi_digit"] for r in m], [3, 1, 4, 1, 5, 9, 2])
        self.assertEqual([r["pi_position"] for r in m], [1, 2, 3, 4, 5, 6, 7])
        cont = codex_math.pi_digit_map(["a", "b"], start=8)
        self.assertEqual([r["pi_digit"] for r in cont], [6, 5])

    def test_fibonacci(self):
        self.assertEqual(codex_math.fibonacci_sequence(10), [1, 1, 2, 3, 5, 8, 13, 21, 34, 55])
        self.assertAlmostEqual(codex_math.fibonacci_ratios(40)[-1], (1 + math.sqrt(5)) / 2, places=10)
        s = codex_math.fibonacci_mod10(120)
        self.assertEqual(s[:60], s[60:])

    def test_figure_eight_alexander(self):
        f = codex_math.alexander_figure_eight
        self.assertAlmostEqual(f(1), 1.0)
        self.assertAlmostEqual(abs(f(-1)), 5.0)
        for t in (0.3, 2.0, -0.7):
            self.assertAlmostEqual(f(t), f(1 / t))
        for th in (0.0, 0.9, 2.2):
            v = f(cmath.exp(1j * th))
            self.assertAlmostEqual(v.real, 3 - 2 * math.cos(th))
            self.assertAlmostEqual(v.imag, 0.0)
        self.assertTrue(codex_math.figure_eight_checks()["ok"])
        self.assertAlmostEqual(abs(codex_math.alexander_trefoil(-1)), 3.0)

    def test_figure_eight_jones(self):
        j = codex_math.jones_figure_eight
        self.assertAlmostEqual(j(1), 1.0)
        for q in (0.5, 1.7, cmath.exp(2j * math.pi / 5)):
            self.assertAlmostEqual(j(q), j(1 / q))

    def test_pi_codex_digits(self):
        phi = (1 + math.sqrt(5)) / 2
        self.assertAlmostEqual(codex_math.PI_CODEX, math.pi * phi)
        for d in range(1, 10):
            self.assertEqual(codex_math.digit_to_bits(d), format(d, "04b"))
            raw = math.modf(d * phi)[0]
            self.assertAlmostEqual(codex_math.digit_weight(d), max(math.modf(raw * math.pi * phi)[0], 1e-9))
            bits = format(d, "04b")
            cosmo = codex_math.digit_weight(d) * phi
            for i, (a, ch) in enumerate(zip(codex_math.pi_codex_angles_for_digit(d), bits)):
                w = (i + 1) / 4
                self.assertAlmostEqual(a, int(ch) * math.pi / 2 + cosmo / (w * w + 0.1) * math.pi / 8)

    def test_self_test(self):
        r = codex_math.self_test()
        self.assertEqual(r["passed"], r["total"])


class MemoryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.store = ev.MemoryStore(str(self.dir / "codex_memory.db"))
        self.notes = self.dir / "notes.md"
        self.notes.write_text(
            "# Notes\n"
            "The figure-eight knot 4_1 has Alexander polynomial Delta_41(t) = -t + 3 - t^-1 and determinant 5.\n"
            "Carbon-14 has a published half-life of about 5730 years according to the isotope table.\n"
            "The Nexus Android app connects to the QLink bridge on the local laptop.\n"
            "Jupiter has an orbital period of about 4333 days around the Sun.\n"
            "Saturn has an orbital period of about 10759 days around the Sun.\n"
            "Mercury has an orbital period of about 88 days around the Sun.\n"
            "Venus has an orbital period of about 225 days around the Sun.\n",
            encoding="utf-8")
        self.summary = ev.ingest_paths(self.store, [self.notes])

    def tearDown(self):
        self.store.close()
        self.tmp.cleanup()

    def test_ingest_promotes_grounded_facts(self):
        self.assertGreaterEqual(self.summary["promoted"], 6)
        self.assertEqual(self.summary["rejected"], 0)

    def test_topic_triggered_recall(self):
        hits = self.store.recall("What is the Alexander polynomial of the figure-eight knot?", k=3)
        self.assertTrue(hits)
        self.assertLessEqual(len(hits), 3)
        self.assertIn("figure-eight", hits[0]["fact"])
        total = self.store.counts()["verified_facts"]
        self.assertLess(len(hits), total)
        for h in hits:
            self.assertNotIn("Carbon-14", h["fact"])

    def test_recall_top_k_and_unrelated(self):
        hits = self.store.recall("orbital period of planets around the Sun", k=2)
        self.assertEqual(len(hits), 2)
        self.assertEqual(self.store.recall("banana bread recipe with walnuts"), [])
        self.assertEqual(self.store.recall("the and of"), [])

    def test_context_injection_only_relevant(self):
        ctx, facts, tools = ev.build_context(self.store, "Tell me the Carbon-14 half-life")
        self.assertIn("[VERIFIED MEMORY]", ctx)
        self.assertIn("Carbon-14", ctx)
        self.assertNotIn("Saturn", ctx)
        ctx2, facts2, _ = ev.build_context(self.store, "banana bread recipe")
        self.assertEqual(facts2, [])
        self.assertNotIn("[VERIFIED MEMORY]", ctx2)

    def test_codex_tool_injection(self):
        ctx, _, tools = ev.build_context(self.store, "Encode bits 0101 with QSAM and show the figure-eight knot")
        self.assertIn("[CODEX TOOL]", ctx)
        self.assertIn("roundtrip_ok = True", ctx)
        self.assertIn("|Delta(-1)| = 5", ctx)

    def test_retention_gate(self):
        ok, reason = ev.add_manual_candidate(self.store, str(self.notes),
                                             "Carbon-14 has a half-life of 12 years.",
                                             "What is the half-life of Carbon-14?", "Carbon-14 has a half-life of 12 years.")
        self.assertFalse(ok)
        self.assertIn("not grounded", reason)
        ok, reason = ev.add_manual_candidate(self.store, str(self.notes),
                                             "Jupiter has an orbital period of about 4333 days around the Sun.",
                                             "Orbital period of Jupiter?", "The Nexus Android app connects to the QLink bridge on the local laptop.")
        self.assertFalse(ok)
        self.assertIn("does not cover", reason)
        ok, _ = ev.add_manual_candidate(self.store, str(self.notes),
                                        "Mercury has an orbital period of about 88 days around the Sun.",
                                        "Orbital period of Mercury?", "Mercury has an orbital period of about 88 days around the Sun.")
        self.assertFalse(ok)  # duplicate of an already retained fact
        facts = " ".join(f["fact"] for f in self.store.verified_facts())
        self.assertNotIn("12 years", facts)
        self.assertGreaterEqual(self.store.counts()["rejected"], 2)

    def test_model_quiz_check(self):
        expected = "The figure-eight knot 4_1 has Alexander polynomial Delta_41(t) = -t + 3 - t^-1 and determinant 5."
        self.assertTrue(ev.check_model_answer("Delta_41(t) = -t + 3 - t^-1, determinant 5 for the figure-eight knot", expected)[0])
        self.assertFalse(ev.check_model_answer("UNKNOWN", expected)[0])
        self.assertFalse(ev.check_model_answer("It is a trefoil polynomial.", expected)[0])

    def test_secret_lines_skipped(self):
        p = self.dir / "leak.md"
        p.write_text("The service api_key = ABCDEF1234567890XYZ is stored in the config file.\n"
                     "The quantum calculator defaults to local simulation for every run.\n", encoding="utf-8")
        s = ev.ingest_paths(self.store, [p])
        self.assertEqual(s["skipped_secret"], 1)
        self.assertFalse(any("ABCDEF" in f["fact"] for f in self.store.verified_facts()))

    def test_json_ingest(self):
        p = self.dir / "bench.json"
        p.write_text(json.dumps({"benchmark": {"fibonacci_worse_than_baseline_percent": 5.6},
                                 "qa": [{"question": "Which knot is the figure-eight knot?", "answer": "The figure-eight knot is the knot 4_1 with determinant five."}]}), encoding="utf-8")
        s = ev.ingest_paths(self.store, [p])
        self.assertGreaterEqual(s["promoted"], 1)
        self.assertTrue(self.store.recall("Which knot is the figure-eight knot 4_1?"))

    def test_jsonl_export(self):
        out = self.dir / "qai2_codex_train.jsonl"
        n = ev.export_jsonl(self.store, str(out))
        rows = [json.loads(l) for l in out.read_text(encoding="utf-8").splitlines()]
        self.assertEqual(len(rows), n)
        self.assertGreater(n, len(ev.CODEX_QA))
        for r in rows:
            self.assertIsInstance(r["instruction"], str)
            self.assertIsInstance(r["input"], str)
            self.assertIsInstance(r["output"], str)
            self.assertTrue(r["instruction"].strip() and r["output"].strip())
            self.assertTrue(r["verified"])
        self.assertTrue(any("Carbon-14" in r["output"] for r in rows))

    def test_claim_check(self):
        flagged = ev.apply_claim_check("The fidelity was 99.73% and this is proven.", "deep: physics fidelity?", "")
        self.assertIn("claim check: low-confidence/unsupported", flagged)
        clean = ev.apply_claim_check("Sun maps to 3.", "deep: pi mapping", "Sun -> 3")
        self.assertIn("claim check", clean)


class QLinkTests(unittest.TestCase):
    def test_sha256_word_bits_match_reference(self):
        word = "QAI2"
        digest = hashlib.sha256(word.encode()).digest()
        ref = [(byte >> s) & 1 for byte in digest for s in range(7, -1, -1)][:16]
        self.assertEqual(ql.bits_from_text_hash(word), ref)
        self.assertEqual(len(ref), 16)

    def test_fnv1a_v11_bits(self):
        self.assertEqual(ql.fnv1a32(""), 2166136261)
        self.assertEqual(ql.fnv1a32("a"), 0xE40C292C)
        h = ql.fnv1a32("nexus")
        self.assertEqual(ql.bits_from_word_v11("Nexus"), [(h >> i) & 1 for i in range(8)])
        self.assertEqual(ql.GF_V11_GOLDEN, 0.6180339887)

    def test_qtoken_fields_and_roundtrip(self):
        qt = ql.qtoken(ql.bits_from_text_hash("codex"), text="codex")
        for i, b in enumerate(qt["bits"]):
            self.assertAlmostEqual(qt["thetas"][i], b * math.pi / 2 + 1.058 * math.pi / 8, places=8)
            self.assertAlmostEqual(qt["alphas"][i], math.cos(qt["thetas"][i] / 2), places=8)
            self.assertAlmostEqual(qt["betas"][i], math.sin(qt["thetas"][i] / 2), places=8)
        self.assertTrue(qt["roundtrip_ok"])
        self.assertEqual(ql.decode_qtoken(qt), qt["bits"])
        qs = ql.qtoken("0101", mode="qsam")
        self.assertEqual(qs["mode"], "qsam")
        self.assertTrue(qs["roundtrip_ok"])

    def test_codex_state_and_metric(self):
        a, b = ql.codex_state(0.7)
        self.assertAlmostEqual(abs(a) ** 2 + abs(b) ** 2, 1.0)
        self.assertAlmostEqual(b.imag, math.sin(0.35) * math.sin(0.7))
        self.assertAlmostEqual(ql.metric_g_f([[-1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]), 0.5)

    def test_bridge_state(self):
        self.assertEqual([round(x, 9) for x in ql.bridge_angles([1, 2, 3])], [0.0, round(math.pi / 2, 9), round(math.pi, 9)])
        self.assertEqual(ql.bridge_angles([5, 5]), [math.pi / 4, math.pi / 4])
        st = ql.bridge_state([1, 2, 3])
        self.assertEqual(len(st), 8)
        self.assertAlmostEqual(sum(x * x for x in st), 1.0)
        z = ql.z_expectations(st)
        for got, th in zip(z, [0.0, math.pi / 2, math.pi]):
            self.assertAlmostEqual(got, math.cos(th), places=9)

    def test_attention_qas_awareness(self):
        toks = ql.word_qtokens("qlink q token bridge")
        mat = ql.q_attention([t["betas"] for t in toks])
        self.assertEqual(len(mat), 4)
        for i in range(4):
            self.assertAlmostEqual(mat[i][i], toks[i] and abs(sum(b * b for b in toks[i]["betas"]) / 16), places=5)
        qas = ql.qas_from_tokens(toks)
        self.assertTrue(0 <= qas <= 1)
        self.assertAlmostEqual(ql.self_awareness(0.94, 1.0, 0.0), 0.94)
        self.assertAlmostEqual(ql.qsam_theta(1, 0, 2), math.pi / 2 + (1 / (0.25 + 0.1)) * math.pi / 8)

    def test_envelope_roundtrip_unicode(self):
        for text in ("hello Nexus", "QLink ✓ π knot 4_1", ""):
            env = ql.make_envelope(text, sender="cyril-qai", recipient="qai2-codex-evolve")
            v = ql.validate_envelope(json.dumps(env))
            self.assertTrue(v["ok"], v["errors"])
            self.assertEqual(v["decoded_payload"], text)

    def test_tamper_detection(self):
        env = ql.make_envelope("transfer 10")
        self.assertFalse(ql.validate_envelope(dict(env, payload="transfer 99"))["ok"])
        bad = json.loads(json.dumps(env))
        bad["qtoken_payload"]["thetas"][0] += math.pi / 2
        self.assertFalse(ql.validate_envelope(bad)["ok"])
        bad2 = json.loads(json.dumps(env))
        bad2["qtoken_words"][0]["bits"][0] ^= 1
        self.assertFalse(ql.validate_envelope(bad2)["ok"])
        self.assertFalse(ql.validate_envelope("not json")["ok"])
        self.assertFalse(ql.validate_envelope(dict(env, protocol="other"))["ok"])

    def test_handshake_reply(self):
        hello = ql.make_envelope("hi", sender="nexus-android", msg_type="hello")
        ack = ql.handshake_reply(hello)
        self.assertEqual(ack["type"], "hello-ack")
        self.assertEqual(ack["reply_to"], hello["id"])
        self.assertEqual(ack["to"], "nexus-android")
        self.assertTrue(ql.validate_envelope(ack)["ok"])
        self.assertEqual(json.loads(ack["payload"])["echo_sha256"], hello["payload_sha256"])
        err = ql.handshake_reply(ql.make_envelope("x", msg_type="message"))
        self.assertEqual(err["type"], "error")

    def test_http_bridge(self):
        httpd = ql.serve("127.0.0.1", 0, on_message=lambda text, env: "echo: " + text)
        port = httpd.server_address[1]
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()
        try:
            base = f"http://127.0.0.1:{port}"
            with urllib.request.urlopen(base + "/qlink/health", timeout=5) as r:
                self.assertTrue(json.loads(r.read())["ok"])
            ack = ql.post_envelope(base + "/qlink/handshake", ql.make_envelope("hi", sender="nexus-desktop", msg_type="hello"))
            self.assertEqual(ack["type"], "hello-ack")
            self.assertTrue(ql.validate_envelope(ack)["ok"])
            rep = ql.post_envelope(base + "/qlink/message", ql.make_envelope("ping", sender="cyril-qai"))
            self.assertEqual(rep["type"], "ack")
            self.assertEqual(ql.validate_envelope(rep)["decoded_payload"], "echo: ping")
            tampered = ql.make_envelope("ping")
            tampered["payload"] = "pong"
            with self.assertRaises(urllib.error.HTTPError) as cm:
                ql.post_envelope(base + "/qlink/message", tampered)
            self.assertEqual(cm.exception.code, 400)
        finally:
            httpd.shutdown()
            httpd.server_close()


# ------------------------------------------------------------------ runtime v22 merge
import base64  # noqa: E402
import io  # noqa: E402
import sqlite3  # noqa: E402
import re  # noqa: E402
import subprocess  # noqa: E402
import zlib  # noqa: E402

from runtime_v22 import claim_ceiling_memory as ccm  # noqa: E402
from runtime_v22 import negentropy_router as ngr  # noqa: E402

sys.path.insert(0, str(HERE / "quantum_utils"))
import decode_job_results as djr  # noqa: E402


def _npy_uint8(rows):
    """Write a minimal .npy v1.0 uint8 array (stdlib) with shape (n, width)."""
    n = len(rows)
    width = len(rows[0]) if rows else 0
    header = "{'descr': '|u1', 'fortran_order': False, 'shape': (%d, %d), }" % (n, width)
    pad = (64 - ((10 + len(header) + 1) % 64)) % 64
    header = header + " " * pad + "\n"
    body = bytes(b for row in rows for b in row)
    return b"\x93NUMPY\x01\x00" + len(header).to_bytes(2, "little") + header.encode("latin1") + body


def _sampler_v2(pubs):
    """pubs: list of dict field -> (num_bits, rows of packed bytes)."""
    out = []
    for fields in pubs:
        f = {}
        for name, (num_bits, rows) in fields.items():
            enc = base64.b64encode(zlib.compress(_npy_uint8(rows))).decode()
            f[name] = {"__type__": "BitArray", "__value__": {"num_bits": num_bits, "shape": [],
                                                           "array": {"__type__": "ndarray", "__value__": enc}}}
        out.append({"__type__": "SamplerPubResult", "__value__": {"data": {"fields": f}}})
    return {"__type__": "PrimitiveResult", "__value__": {"pub_results": out}}


def _packbits(bits):
    out = bytearray()
    for i in range(0, len(bits), 8):
        byte = 0
        for j, b in enumerate(bits[i:i + 8]):
            byte |= (b & 1) << (7 - j)
        out.append(byte)
    return bytes(out)


class RuntimeV22ModuleTests(unittest.TestCase):
    def test_sha256_content_ids(self):
        a = ccm._sha256_id("Title", "Insight text", "src")
        self.assertEqual(len(a), 64)
        self.assertEqual(a, hashlib.sha256(b"Title\nInsight text\nsrc").hexdigest())
        self.assertEqual(a, ccm._sha256_id(" Title ", "Insight text ", "src"))
        self.assertNotEqual(a, ccm._sha256_id("Title", "Other insight", "src"))

    def test_claim_ceiling_gate(self):
        mem = ccm.ClaimCeilingMemory()
        active = mem.ingest(title="A", topic="T", insight="i", claim_ceiling="Does not prove X.")
        quar = mem.ingest(title="B", topic="T", insight="j", claim_ceiling="   ")
        none = mem.ingest(title="C", topic="T", insight="k", claim_ceiling=None)
        self.assertEqual(active.status, "active")
        self.assertEqual(quar.status, "quarantined")
        self.assertEqual(none.status, "quarantined")
        self.assertEqual(mem.stats(), {"active_count": 1, "quarantined_count": 2})
        with self.assertRaises(ValueError):
            ccm.ClaimCeilingMemory(strict=True).ingest(title="D", topic="T", insight="k", claim_ceiling="")

    def test_entropy_weighted_decay(self):
        focused = ccm.MemoryEntry("1", "f", "Q", "i", "c", age_days=5, topic_hits={"Q": 20})
        noisy = ccm.MemoryEntry("2", "n", "Q", "i", "c", age_days=5, topic_hits={"Q": 5, "C": 5, "M": 5, "E": 5})
        self.assertAlmostEqual(ccm.distribution_entropy_bits({"Q": 5, "C": 5, "M": 5, "E": 5}), 2.0)
        self.assertAlmostEqual(focused.retention_score(0.1), math.exp(-0.1 * 5))
        self.assertAlmostEqual(noisy.retention_score(0.1), math.exp(-0.1 * 2 * 5))
        self.assertGreater(focused.retention_score(0.1), noisy.retention_score(0.1))
        mem = ccm.ClaimCeilingMemory(decay_rate=0.1)
        f = mem.ingest(title="f", topic="Q", insight="i", claim_ceiling="c", age_days=5, topic_hits={"Q": 20})
        n = mem.ingest(title="n", topic="Q", insight="j", claim_ceiling="c", age_days=5, topic_hits={"Q": 5, "C": 5, "M": 5, "E": 5})
        removed = mem.prune(min_retention=0.5)
        self.assertIn(n.entry_id, removed)
        self.assertNotIn(f.entry_id, removed)

    def test_negentropy_math_and_routes(self):
        self.assertAlmostEqual(ngr.shannon_entropy([1, 1, 1, 1]), 2.0)
        self.assertAlmostEqual(ngr.normalized_negentropy([1, 1, 1, 1]), 0.0)
        self.assertAlmostEqual(ngr.normalized_negentropy([1, 0, 0, 0]), 1.0)
        self.assertAlmostEqual(ngr.normalized_negentropy([3, 1]), 1.0 - (-(0.75 * math.log2(0.75) + 0.25 * math.log2(0.25))))
        self.assertEqual(ngr.choose_route([0.92, 0.04, 0.02, 0.02]).target, "primary-qai2")
        self.assertEqual(ngr.choose_route([0.26, 0.25, 0.25, 0.24]).target, "fallback-cloud")
        self.assertEqual(ngr.choose_route([1, 0], primary_available=False).target, "fallback-cloud")
        self.assertEqual(ngr.choose_route([1, 0], has_media=True).target, "multimodal-cloud")
        for bad in ([], [-1, 2], [float("nan"), 1]):
            with self.assertRaises(ValueError):
                ngr.normalized_negentropy(bad)


class DecodeJobResultsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, name, obj):
        p = self.dir / name
        p.write_text(json.dumps(obj), encoding="utf-8")
        return str(p)

    def test_sampler_v2_single_pub(self):
        # 3-bit values stored one per byte: 0b101, 0b101, 0b011, 0b000
        path = self.write("s2.json", _sampler_v2([{"meas": (3, [[5], [5], [3], [0]])}]))
        self.assertEqual(djr.decode(path), {"meas": {"101": 2, "011": 1, "000": 1}})

    def test_sampler_v2_all_pubs_and_fields(self):
        path = self.write("multi.json", _sampler_v2([
            {"meas": (3, [[5], [5], [3], [0]]), "aux": (2, [[2], [2], [1]])},
            {"meas": (3, [[3], [7]])},
        ]))
        out = djr.decode(path)
        self.assertEqual(out["meas"], {"101": 2, "011": 2, "000": 1, "111": 1})
        self.assertEqual(out["aux"], {"10": 2, "01": 1})

    def test_sampler_v2_multibyte_rows(self):
        # 10 bits -> 2 bytes per shot, big-endian byte order as stored by BitArray
        path = self.write("wide.json", _sampler_v2([{"c": (10, [[0b00000010, 0b00000001], [0b00000010, 0b00000001]])}]))
        self.assertEqual(djr.decode(path), {"c": {"1000000001": 2}})

    def test_v02_schema(self):
        bits = [1, 0, 1, 0, 1, 0]
        obj = {"schema_version": "0.2", "data": [{"results": {"c": {"shape": [2, 3], "data": base64.b64encode(_packbits(bits)).decode()}}},
                                                {"results": {"c": {"shape": [1, 3], "data": base64.b64encode(_packbits([1, 0, 1])).decode()}}}]}
        self.assertEqual(djr.decode(self.write("v02.json", obj)), {"c": {"101": 2, "010": 1}})

    def test_unknown_payload_returns_empty(self):
        self.assertEqual(djr.decode(self.write("x.json", {"hello": "world"})), {})

    def test_stdlib_only(self):
        src = (HERE / "quantum_utils" / "decode_job_results.py").read_text(encoding="utf-8")
        self.assertNotRegex(src, r"(?m)^\s*(import|from)\s+numpy\b")
        code = "import sys; sys.path.insert(0, %r); import decode_job_results; print('numpy' in sys.modules)" % str(HERE / "quantum_utils")
        out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
        self.assertEqual(out.stdout.strip(), "False")

    def test_cli_decode_job(self):
        path = self.write("s2.json", _sampler_v2([{"meas": (3, [[5], [3]])}]))
        out = subprocess.run([sys.executable, str(HERE / "evolve_codex.py"), "--db", str(self.dir / "m.db"), "--decode-job", path],
                             capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(out.stdout), {"meas": {"101": 1, "011": 1}})

    def test_matches_real_exports_if_present(self):
        files = sorted(Path("/workspace/drive-btc-audit/cand/u/workloads").glob("job-*-result.json"))
        if not files:
            self.skipTest("no local job exports")
        for f in files:
            out = djr.decode(str(f))
            self.assertTrue(out, f.name)
            for counts in out.values():
                self.assertGreater(sum(counts.values()), 0)


class MergedMemoryV22Tests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.store = ev.MemoryStore(str(self.dir / "m.db"))

    def tearDown(self):
        self.store.close()
        self.tmp.cleanup()

    def cards(self, name, cards):
        p = self.dir / name
        p.write_text(json.dumps(cards), encoding="utf-8")
        return p

    def test_notes_get_content_id_and_default_ceiling(self):
        notes = self.dir / "n.md"
        notes.write_text("The figure-eight knot 4_1 has Alexander polynomial Delta_41(t) = -t + 3 - t^-1 and determinant 5.\n", encoding="utf-8")
        ev.ingest_paths(self.store, [notes])
        rows = self.store.verified_facts()
        self.assertEqual(len(rows), 1)
        self.assertEqual(len(rows[0]["content_id"]), 64)
        self.assertEqual(rows[0]["content_id"], ev._sha256_id(rows[0]["topic"], rows[0]["fact"], rows[0]["source"]))
        self.assertEqual(rows[0]["claim_ceiling"], ev.DEFAULT_CLAIM_CEILING)
        hits = self.store.recall("figure-eight knot Alexander polynomial")
        self.assertEqual(hits[0]["claim_ceiling"], ev.DEFAULT_CLAIM_CEILING)

    def test_cards_claim_ceiling_quarantine(self):
        p = self.cards("cards.json", [
            {"id": "g22", "title": "QNG card", "topic": "QUANTUM", "source": "paper-a",
             "insight": "Quantum natural gradient approximates the SLD geometry of noisy mixed states.",
             "ceiling": "This source does not prove large-scale scalability."},
            {"id": "g23", "title": "Latch card", "topic": "EVOLUTION", "source": "paper-b",
             "insight": "Selective evolution of agents via latent reasoning dynamics chooses training moments.",
             "ceiling": ""},
            {"id": "g24", "title": "No ceiling key", "topic": "CODE", "insight": "Skill policy co evolution improves agent skill libraries over time."},
        ])
        s = ev.ingest_cards(self.store, [p])
        self.assertEqual(s["cards"], 3)
        self.assertEqual(s["promoted"], 1)
        self.assertEqual(s["quarantined"], 2)
        facts = self.store.verified_facts()
        self.assertEqual(len(facts), 1)
        self.assertEqual(facts[0]["claim_ceiling"], "This source does not prove large-scale scalability.")
        self.assertEqual(len(self.store.quarantined_entries()), 2)
        self.assertEqual(self.store.recall("selective evolution latent reasoning"), [])
        hit = self.store.recall("quantum natural gradient SLD geometry")
        self.assertTrue(hit)
        ctx, _, _ = ev.build_context(self.store, "quantum natural gradient SLD geometry")
        self.assertIn("[claim ceiling: This source does not prove large-scale scalability.]", ctx)

    def test_cards_strict_mode(self):
        p = self.cards("strict.json", [{"title": "x", "insight": "A card without any ceiling value at all here.", "ceiling": ""}])
        with self.assertRaises(ValueError):
            ev.ingest_cards(self.store, [p], strict=True)

    def test_blank_ceiling_excluded_from_recall_and_export(self):
        notes = self.dir / "n.md"
        notes.write_text("Carbon-14 has a published half-life of about 5730 years according to the isotope table.\n", encoding="utf-8")
        ev.ingest_paths(self.store, [notes])
        self.store.db.execute("UPDATE facts SET claim_ceiling=''")
        self.store.db.commit()
        self.assertEqual(self.store.recall("Carbon-14 half-life"), [])
        out = self.dir / "train.jsonl"
        ev.export_jsonl(self.store, str(out))
        self.assertNotIn("Carbon-14", out.read_text(encoding="utf-8"))

    def test_retention_decay_and_prune(self):
        notes = self.dir / "n.md"
        notes.write_text("Saturn has an orbital period of about 10759 days around the Sun.\n", encoding="utf-8")
        ev.ingest_paths(self.store, [notes])
        row = self.store.verified_facts()[0]
        self.assertAlmostEqual(self.store._entry_from_row(row).retention_score(0.05), 1.0, places=3)
        old = time.time() - 200 * 86400
        self.store.db.execute("UPDATE facts SET created_at=?", (old,))
        self.store.db.commit()
        row = self.store.verified_facts()[0]
        self.assertLess(self.store._entry_from_row(row).retention_score(0.05), 0.25)
        removed = self.store.prune_decayed(min_retention=0.25)
        self.assertEqual(removed, [row["id"]])
        self.assertEqual(self.store.recall("Saturn orbital period"), [])
        self.assertEqual(self.store.counts()["decayed"], 1)

    def test_recall_records_hits_and_entropy_changes_retention(self):
        notes = self.dir / "n.md"
        notes.write_text("Jupiter has an orbital period of about 4333 days around the Sun.\n", encoding="utf-8")
        ev.ingest_paths(self.store, [notes])
        for q in ("Jupiter orbital period", "planet Jupiter orbit days", "Jupiter period"):
            self.store.recall(q)
        row = self.store.verified_facts()[0]
        hits = json.loads(row["topic_hits"])
        self.assertGreaterEqual(sum(hits.values()), 4)
        self.assertGreaterEqual(len(hits), 2)

    def test_route_memory_negentropy(self):
        self.assertEqual(ev.route_memory([])["decision"], "no-memory")
        self.assertEqual(ev.route_memory([{"relevance": 3.0}])["decision"], "inject")
        self.assertEqual(ev.route_memory([{"relevance": 5.0}, {"relevance": 0.2}])["decision"], "inject")
        self.assertEqual(ev.route_memory([{"relevance": 1.0}, {"relevance": 1.0}, {"relevance": 1.0}])["decision"], "inject-uncertain")

    def test_uncertain_context_flag(self):
        notes = self.dir / "n.md"
        notes.write_text("Mercury has an orbital period of about 88 days around the Sun.\n"
                         "Venus has an orbital period of about 225 days around the Sun.\n"
                         "Mars has an orbital period of about 687 days around the Sun.\n", encoding="utf-8")
        ev.ingest_paths(self.store, [notes])
        ctx, facts, _ = ev.build_context(self.store, "orbital period around the Sun", k=3)
        self.assertEqual(len(facts), 3)
        self.assertIn("memory match uncertain", ctx)

    def test_migration_of_old_database(self):
        path = str(self.dir / "old.db")
        db = sqlite3.connect(path)
        db.executescript("""
        CREATE TABLE facts (id INTEGER PRIMARY KEY, candidate_id INTEGER UNIQUE, source TEXT, topic TEXT, fact TEXT,
          question TEXT, answer TEXT, verified_by TEXT, created_at REAL);
        INSERT INTO facts(candidate_id, source, topic, fact, question, answer, verified_by, created_at)
          VALUES (1, 'old.md', 'knot', 'The figure-eight knot 4_1 has determinant 5 in knot tables.', 'q', 'a', 'v', 1.0);
        """)
        db.commit()
        db.close()
        st = ev.MemoryStore(path)
        try:
            row = st.verified_facts()[0]
            self.assertEqual(len(row["content_id"]), 64)
            self.assertEqual(row["claim_ceiling"], ev.DEFAULT_CLAIM_CEILING)
            self.assertTrue(st.recall("figure-eight knot determinant"))
        finally:
            st.close()

    def test_cli_ingest_cards(self):
        p = self.cards("cli.json", {"cards": [{"title": "t", "insight": "Fibonacci ratios approach the golden ratio phi gradually.", "ceiling": ""}]})
        out = subprocess.run([sys.executable, str(HERE / "evolve_codex.py"), "--db", str(self.dir / "cli.db"), "--ingest-cards", str(p)],
                             capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(out.stdout)["quarantined"], 1)


class BreakthroughCodexKnowledgeTests(unittest.TestCase):
    CARDS = HERE / "knowledge" / "breakthrough_codex_cards.json"
    SUMMARY = HERE / "knowledge" / "13th_chamber_breakthrough_codex.md"
    BRANDS = ("puter", "tavus", "chatterbox", "hugging face", "huggingface")

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.store = ev.MemoryStore(str(self.dir / "bc.db"))

    def tearDown(self):
        self.store.close()
        self.tmp.cleanup()

    def test_cards_have_required_fields_and_honest_ceilings(self):
        data = json.loads(self.CARDS.read_text(encoding="utf-8"))
        cards = data["cards"]
        self.assertGreaterEqual(len(cards), 20)
        ids = [c["id"] for c in cards]
        self.assertEqual(len(ids), len(set(ids)))
        for c in cards:
            for key in ("title", "insight", "source", "topics", "claim_ceiling"):
                self.assertTrue(c.get(key), f"{c.get('id')} missing {key}")
            self.assertIsInstance(c["topics"], list)
            self.assertGreaterEqual(len(c["insight"]), 25)
            ceiling = c["claim_ceiling"].lower()
            self.assertTrue(any(w in ceiling for w in (
                "proposal", "conjecture", "reported", "not ", "unverified", "protocol", "criteria",
                "rule", "statement", "inconsistency", "speculative", "conceptual", "reference",
                "alternative", "architecture", "records",
                "requirement", "asserted", "awaiting", "no ")), c["id"])

    def test_breakthrough_cards_ingest_strict_with_zero_quarantined(self):
        total = len(json.loads(self.CARDS.read_text(encoding="utf-8"))["cards"])
        s = ev.ingest_cards(self.store, [self.CARDS], strict=True)
        self.assertEqual(s["cards"], total)
        self.assertEqual(s["promoted"], total)
        self.assertEqual(s["quarantined"], 0)
        self.assertEqual(s["rejected"], 0)
        self.assertEqual(s["skipped_secret"], 0)
        self.assertEqual(self.store.quarantined_entries(), [])
        facts = self.store.verified_facts()
        self.assertEqual(len(facts), total)
        for f in facts:
            self.assertTrue(f["claim_ceiling"].strip())
            self.assertNotEqual(f["claim_ceiling"], ev.DEFAULT_CLAIM_CEILING)
        again = ev.ingest_cards(self.store, [self.CARDS], strict=True)
        self.assertEqual(again["duplicates"], total)

    def test_cli_strict_ingest_and_recall_shows_ceiling(self):
        db = str(self.dir / "cli_bc.db")
        out = subprocess.run([sys.executable, str(HERE / "evolve_codex.py"), "--db", db, "--ingest-cards",
                              str(self.CARDS), "--strict-ceiling"], capture_output=True, text=True, cwd=str(HERE))
        self.assertEqual(out.returncode, 0, out.stderr)
        s = json.loads(out.stdout)
        self.assertEqual(s["quarantined"], 0)
        self.assertEqual(s["promoted"], s["cards"])
        store = ev.MemoryStore(db)
        try:
            ctx, _, _ = ev.build_context(store, "Navier-Stokes QSAM Test 1 UC threshold vorticity")
            self.assertIn("claim ceiling:", ctx)
            self.assertIn("Millennium", ctx)
        finally:
            store.close()

    def test_plain_ingest_skips_card_files(self):
        s = ev.ingest_paths(self.store, [HERE / "knowledge"])
        self.assertGreaterEqual(s["skipped_card_files"], 1)
        self.assertTrue(ev.is_card_file(HERE / "knowledge" / "nexus-systems-cards.json"))
        self.assertGreater(s["promoted"], 0)
        self.assertTrue(ev.is_card_file(self.CARDS))
        self.assertFalse(ev.is_card_file(self.SUMMARY))

    def test_no_forbidden_branding_or_secrets_in_knowledge(self):
        for path in (self.CARDS, self.SUMMARY):
            text = path.read_text(encoding="utf-8")
            low = text.lower()
            for brand in self.BRANDS:
                self.assertNotIn(brand, low, f"{brand} in {path.name}")
            self.assertFalse(ev.looks_secret(text), path.name)
            self.assertNotRegex(text, r"https?://\S*(Signature|X-Amz|Policy=)")

    def test_build_scripts_ingest_cards_strictly(self):
        for name in ("build-qai2-codex.sh", "build-qai2-codex.ps1"):
            text = (HERE / name).read_text(encoding="utf-8")
            self.assertIn("breakthrough_codex_cards.json", text, name)
            self.assertIn("--strict-ceiling", text, name)


class WebMemorySyncTests(unittest.TestCase):
    """--sync-web-memory / --sync-wp-codex against a local mock memory bank (no network)."""
    WP = HERE / "wordpress-memory"
    CARDS = HERE / "knowledge" / "breakthrough_codex_cards.json"

    @classmethod
    def setUpClass(cls):
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        manifest = json.loads((cls.WP / "manifest.json").read_text(encoding="utf-8"))
        pages = {}
        for slug in ["codex-memory-bank"] + [s["slug"] for s in manifest["shards"]]:
            body = (cls.WP / f"{slug}.html").read_text(encoding="utf-8")
            # WordPress.com renders block comments away and escapes JSON text inside <pre>.
            body = re.sub(r"<!-- /?wp:[^>]*-->\n?", "", body)
            pages[f"/{slug}/"] = body.replace("https://13thchamberllc.com/", "{BASE}/")
        base_placeholder = None
        cls.pages = pages
        cls.hits = []
        hits = cls.hits

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                hits.append(self.path)
                if self.path in pages:
                    data = pages[self.path].encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                else:
                    data = b"not found"
                    self.send_response(404)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *a):
                pass

        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        for k in list(pages):
            pages[k] = pages[k].replace("{BASE}", cls.base)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.store = ev.MemoryStore(str(self.dir / "web.db"))
        self.total = len(json.loads(self.CARDS.read_text(encoding="utf-8"))["cards"])

    def tearDown(self):
        self.store.close()
        self.tmp.cleanup()

    def test_wordpress_source_backup_matches_cards(self):
        manifest = json.loads((self.WP / "manifest.json").read_text(encoding="utf-8"))
        src = {c["id"]: c for c in json.loads(self.CARDS.read_text(encoding="utf-8"))["cards"]}
        self.assertEqual(manifest["index"]["slug"], "codex-memory-bank")
        self.assertEqual(len(manifest["shards"]), 5)
        seen = []
        for shard in manifest["shards"]:
            text = (self.WP / f"{shard['slug']}.html").read_text(encoding="utf-8")
            _, cards, _, errors = ev.parse_codex_page(text)
            self.assertEqual(errors, [])
            self.assertEqual([c["id"] for c in cards], shard["card_ids"])
            for c in cards:
                self.assertEqual({k: v for k, v in c.items() if k != "shard"}, src[c["id"]])
                self.assertIn(f"Claim ceiling (", text)
            seen += [c["id"] for c in cards]
        self.assertEqual(sorted(seen), sorted(src))
        self.assertEqual(len(seen), self.total)
        idx_urls, idx_cards, _, errors = ev.parse_codex_page((self.WP / "codex-memory-bank.html").read_text(encoding="utf-8"))
        self.assertEqual(errors, [])
        self.assertEqual(idx_cards, [])
        self.assertEqual(idx_urls, [s["url"] for s in manifest["shards"]])
        self.assertIn("qai2-codex-index", (self.WP / "codex-memory-bank.html").read_text(encoding="utf-8"))

    def test_wordpress_source_backup_has_no_branding_or_secrets(self):
        for path in sorted(self.WP.glob("*")):
            text = path.read_text(encoding="utf-8")
            low = text.lower()
            low = low.replace("codex-memory-perplexity-archive", "codex-memory-research-archive")  # requested shard slug
            for brand in ("puter", "tavus", "chatterbox", "hugging face", "huggingface", "perplexity"):
                self.assertNotIn(brand, low, f"{brand} in {path.name}")
            self.assertFalse(ev.looks_secret(text), path.name)

    def test_sync_index_follows_shards_and_gates_cards(self):
        s = ev.sync_web_memory(self.store, self.base + "/codex-memory-bank/", strict=True)
        self.assertEqual(s["errors"], [])
        self.assertEqual(s["pages_fetched"], 6)
        self.assertEqual(s["cards_found"], self.total)
        self.assertEqual(s["promoted"], self.total)
        self.assertEqual(s["quarantined"], 0)
        self.assertEqual(s["rejected"], 0)
        facts = self.store.verified_facts()
        self.assertEqual(len(facts), self.total)
        for f in facts:
            self.assertTrue(f["claim_ceiling"].strip())
            self.assertNotEqual(f["claim_ceiling"], ev.DEFAULT_CLAIM_CEILING)
        again = ev.sync_web_memory(self.store, self.base + "/codex-memory-bank", strict=True)
        self.assertEqual(again["promoted"], 0)
        self.assertEqual(again["duplicates"], self.total)
        self.assertEqual(len(self.store.verified_facts()), self.total)

    def test_sync_single_shard_page(self):
        s = ev.sync_web_memory(self.store, self.base + "/codex-memory-muon-navier-stokes/", strict=True)
        self.assertEqual(s["errors"], [])
        self.assertEqual(s["pages"][0]["cards"], 5)
        # shard pages link back to the index, so the rest of the bank is reached too
        self.assertEqual(s["pages_fetched"], 6)
        self.assertEqual(s["promoted"], self.total)
        self.assertEqual(s["cards_found"], self.total)

    def test_off_origin_links_are_not_followed(self):
        fetched = []
        pages = {
            "https://memory.example/codex-memory-bank/": (
                '<pre id="qai2-codex-index" class="qai2-codex-index">{"shards":[{"url":"https://memory.example/codex-memory-a/"},'
                '{"url":"https://evil.example/codex-memory-b/"}]}</pre>'
                '<a href="https://evil.example/codex-memory-c/">x</a><a href="/about/">about</a>'),
            "https://memory.example/codex-memory-a/": (
                '<pre class="qai2-codex-cards qai2-codex-cards-json">{&quot;cards&quot;:[{&quot;id&quot;:&quot;t-1&quot;,'
                '&quot;title&quot;:&quot;Alpha&quot;,&quot;topic&quot;:&quot;alpha&quot;,&quot;insight&quot;:&quot;Alpha insight text for testing.&quot;,'
                '&quot;claim_ceiling&quot;:&quot;Proposal only.&quot;,&quot;source&quot;:&quot;fixture&quot;}]}</pre>'),
        }

        def fetcher(url):
            fetched.append(url)
            if url not in pages:
                raise OSError("404")
            return pages[url]

        s = ev.sync_web_memory(self.store, "https://memory.example/codex-memory-bank/", strict=True, fetcher=fetcher)
        self.assertEqual(sorted(fetched), ["https://memory.example/codex-memory-a/", "https://memory.example/codex-memory-bank/"])
        self.assertEqual(s["promoted"], 1)
        self.assertEqual(s["errors"], [])

    def test_script_blocks_and_missing_ceiling(self):
        page = ('<script type="application/json" class="qai2-codex-cards">[{"id":"s-1","title":"Good","topic":"t",'
                '"insight":"Good card insight text.","claim_ceiling":"Reported only.","source":"fixture"},'
                '{"id":"s-2","title":"No ceiling","topic":"t","insight":"Card without a ceiling.","source":"fixture"}]</script>')
        s = ev.sync_web_memory(self.store, "https://memory.example/codex-memory-s/", fetcher=lambda u: page)
        self.assertEqual(s["cards_found"], 2)
        self.assertEqual(s["promoted"], 1)
        self.assertEqual(s["quarantined"], 1)
        self.assertEqual(len(self.store.quarantined_entries()), 1)
        store2 = ev.MemoryStore(str(self.dir / "strict.db"))
        try:
            with self.assertRaises(ValueError):
                ev.sync_web_memory(store2, "https://memory.example/codex-memory-s/", strict=True, fetcher=lambda u: page)
            self.assertEqual(store2.verified_facts(), [])  # strict mode writes nothing when any card lacks a ceiling
        finally:
            store2.close()

    def test_invalid_json_block_reported(self):
        s = ev.sync_web_memory(self.store, "https://memory.example/codex-memory-x/",
                               fetcher=lambda u: '<pre class="qai2-codex-cards">{not json</pre>')
        self.assertEqual(s["cards_found"], 0)
        self.assertEqual(len(s["errors"]), 1)

    def test_cli_sync_web_memory_and_default_flag(self):
        db = str(self.dir / "cli_web.db")
        out = subprocess.run([sys.executable, str(HERE / "evolve_codex.py"), "--db", db, "--sync-web-memory",
                              self.base + "/codex-memory-bank/", "--strict-ceiling"], capture_output=True, text=True, cwd=str(HERE))
        self.assertEqual(out.returncode, 0, out.stderr)
        s = json.loads(out.stdout)
        self.assertEqual(s["promoted"], self.total)
        self.assertEqual(s["quarantined"], 0)
        self.assertEqual(ev.WP_CODEX_MEMORY_URL, "https://13thchamberllc.com/codex-memory-bank/")
        helptext = subprocess.run([sys.executable, str(HERE / "evolve_codex.py"), "--help"], capture_output=True, text=True).stdout
        self.assertIn("--sync-wp-codex", helptext)
        self.assertIn("--sync-web-memory", helptext)


if __name__ == "__main__":
    unittest.main(verbosity=2)
