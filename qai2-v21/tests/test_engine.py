import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from engine.qtoken import QTokenEncoder, theta, PI, decode_bit, DEFAULT_G_F
from engine.qlink import measure
from engine.entities import route
from engine.router import complete
from engine.trainer import train
from engine.attention import attend
from engine.evolve import evolve_from_life
from engine.modelife import record, recent
from engine.phase_route import phase_route, MODELIFE_CLOCK


def test_codex_formula():
    t0 = theta(0, 1.058)
    t1 = theta(1, 1.058)
    assert abs(t0 - (1.058 * PI / 8)) < 1e-9
    assert abs(t1 - (PI / 2 + 1.058 * PI / 8)) < 1e-9


def test_encode_roundtrip():
    enc = QTokenEncoder()
    tokens = enc.encode("quantum token route")
    assert len(tokens) == 3
    assert all(len(t.bits) == 16 for t in tokens)
    assert all(t.decoded_bits() == t.bits for t in tokens)
    assert enc.decode_hint(tokens) == "quantum token route"


def test_qsam_roundtrip():
    enc = QTokenEncoder(mode="qsam")
    tok = enc.encode_bits("10110")
    assert tok.decoded_bits() == tok.bits
    assert "NOT A LIVE IBM JOB" in tok.to_qasm()


def test_decode_bit_inverse():
    for b in (0, 1):
        assert decode_bit(theta(b, DEFAULT_G_F), DEFAULT_G_F) == b


def test_qlink_bounds():
    state = measure("XO ALPHA QSAM")
    assert 0 <= state.qas <= 1
    assert state.chsh >= 2.0
    assert state.chsh <= 2.828 + 1e-6


def test_router_local():
    out = complete("ping QAS", backend="local-q")
    assert "QAS" in out


def test_entity_router():
    r = route("Give the Universal Codex formula theta")
    assert r.entity == "CODEX"
    assert r.job in ("codex", "qubit")
    assert r.model


def test_train_analog():
    result = train(seconds=0.3)
    assert result["ibm_live"] is False
    assert result["steps"] >= 1
    assert result["final"]["gate"] in ("PASS", "HOLD")


def test_modelife():
    ep = record("test", {"ok": True, "entity": "CODEX"})
    assert ep["kind"] == "test"
    assert recent(1)


def test_phase_route_v20():
    routed = phase_route("theta encode QSAM route")
    assert routed["version"] == "20.0.0"
    assert routed["phase"]["roundtrip_ok"] is True
    assert routed["clock"]["bpm"] == 62
    assert routed["clock"]["cell_phase"] == "G2"
    assert routed["clock"]["qas"] == 0.908
    assert MODELIFE_CLOCK["score_escort"] == "PASS"
    assert routed["clock"]["ibm_live"] is False


def test_q_attention():
    pack = attend("bank river data")
    assert pack["entanglement_density"] > 0
    assert len(pack["matrix"]) == 3


def test_evolve():
    out = evolve_from_life()
    assert "weights" in out
    assert "CODEX" in out["weights"]


def test_research_rag():
    try:
        from foundation.retrieve import answer_from_research
    except Exception as exc:
        print("research-RAG skipped:", exc)
        return
    ans = answer_from_research("Universal Codex formula theta")
    assert "research-RAG" in ans
    assert "theta" in ans.lower() or "codex" in ans.lower() or "π" in ans or "pi" in ans.lower()


def test_route_score_R():
    from engine.consciousness import compute_route_score

    scored = compute_route_score("Give the Universal Codex formula theta")
    assert 0.0 <= scored["R"] <= 1.0
    assert 0.0 <= scored["R18"] <= 1.0
    assert "QAS" in scored["components"]
    assert abs(sum(scored["weights"].values()) - 1.0) < 1e-9
    assert scored["sroute"]["winner"] in (
        "NEXUS",
        "ORACLE",
        "GENESIS",
        "CODEX",
        "XOALPHA",
        "OPUS",
    )


def test_consciousness_tick():
    from engine.consciousness import reset, tick, snapshot

    reset()
    out = tick("self-reference loop check")
    assert "score" in out and "consciousness" in out
    assert out["score"]["R"] >= 0.0
    snap = snapshot()
    assert snap["buffer_len"] >= 1
    assert snap["steps"] >= 1


def test_sroute_codex():
    from engine.sroute import sroute

    out = sroute("Give the Universal Codex formula theta Q-Token", qas=0.9, R=0.85)
    assert out["winner"] == "CODEX"
    assert out["ibm_live"] is False
    assert 0.0 <= out["R18"] <= 1.0


if __name__ == "__main__":
    test_codex_formula()
    test_encode_roundtrip()
    test_qsam_roundtrip()
    test_decode_bit_inverse()
    test_qlink_bounds()
    test_router_local()
    test_entity_router()
    test_train_analog()
    test_modelife()
    test_phase_route_v20()
    test_q_attention()
    test_evolve()
    test_research_rag()
    test_route_score_R()
    test_consciousness_tick()
    test_sroute_codex()
    print("ALL TESTS PASSED")
