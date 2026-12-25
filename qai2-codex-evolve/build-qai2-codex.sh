#!/usr/bin/env bash
# Build and self-test qai2-codex-evolve on Linux (free, local Ollama).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODELFILE="$HERE/../modelfiles/Modelfile.qai2-codex-evolve"
PY="${PYTHON:-python3}"

command -v ollama >/dev/null || { echo "Ollama is not installed or not on PATH."; exit 1; }
if ! ollama list | awk '{print $1}' | grep -Eq '^josephdougherty483/qai2(:latest)?$'; then
  echo "Base model josephdougherty483/qai2 not found locally; pulling it (free)."
  ollama pull josephdougherty483/qai2
fi
ollama create qai2-codex-evolve -f "$MODELFILE"

"$PY" "$HERE/codex_math.py" self-test >/dev/null && echo "codex_math self-test: PASS"
"$PY" "$HERE/qlink_qtoken.py" self-test
( cd "$HERE" && "$PY" -m unittest test_evolve_codex 2>&1 | tail -n 3 )
"$PY" "$HERE/evolve_codex.py" --ingest "$HERE/knowledge"
if [ -f "$HERE/knowledge/breakthrough_codex_cards.json" ]; then
  "$PY" "$HERE/evolve_codex.py" --ingest-cards "$HERE/knowledge/breakthrough_codex_cards.json" --strict-ceiling
fi
ollama run qai2-codex-evolve "Reply with one sentence: who are you?" || true
echo "qai2-codex-evolve is ready. Start the learning chat with: $PY $HERE/evolve_codex.py --chat"
