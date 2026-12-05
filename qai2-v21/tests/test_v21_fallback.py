import sys
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from engine import router
from engine.memory_recall import learn_qa, recall_memory


def test_v21_primary_qai2_ollama():
    with patch.object(router, "ollama_chat", return_value="QAI2-v21 primary response") as mock_ollama:
        res = router.complete_with_meta("Explain QSAM phase packets", backend="qai2", auto_evolve=False)
        assert mock_ollama.called
        assert res["engine"] == "qai2-ollama"
        assert res["fallback_used"] is False
        assert res["reply"] == "QAI2-v21 primary response"
        assert res["version"] == "21.0.0"
        assert res["q_tokens"] > 0


def test_v21_automatic_gemini_fallback():
    with patch.object(router, "ollama_chat", side_effect=ConnectionRefusedError("Ollama offline")), \
         patch.object(router, "gemini_chat", return_value="Gemini fallback answer") as mock_gemini:
        res = router.complete_with_meta("Explain SCORE vs ESCORT", backend="qai2", auto_evolve=False)
        assert mock_gemini.called
        assert res["engine"] == "gemini-fallback"
        assert res["fallback_used"] is True
        assert res["reply"] == "Gemini fallback answer"
        assert any("qai2-ollama" in e for e in res["errors"])


def test_v21_offline_local_q_fallback():
    with patch.object(router, "ollama_chat", side_effect=ConnectionRefusedError("Ollama offline")), \
         patch.object(router, "gemini_chat", side_effect=RuntimeError("No Gemini key")):
        res = router.complete_with_meta("How can QAI2 improve memory recall?", backend="qai2", auto_evolve=False)
        assert res["engine"] == "local-q-fallback"
        assert res["fallback_used"] is True
        assert "QAI2 v21 / local-q" in res["reply"]


def test_v21_gen6_memory_recall_and_learn():
    hits = recall_memory("How can QAI2 improve its memory recall accuracy?", top_k=2)
    assert len(hits) >= 1
    out = learn_qa(
        "What is the v21 failover chain?",
        "QAI2 Ollama primary with automatic Gemini fallback and local-q offline safety net.",
        source="test_v21_fallback",
        topic="EVOLUTION",
    )
    assert out["ok"] is True
    assert out["generation"] >= 7


if __name__ == "__main__":
    test_v21_primary_qai2_ollama()
    test_v21_automatic_gemini_fallback()
    test_v21_offline_local_q_fallback()
    test_v21_gen6_memory_recall_and_learn()
    print("ALL V21 FALLBACK & MEMORY TESTS PASSED")
