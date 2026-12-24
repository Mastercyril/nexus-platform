# qai2-codex-evolve

A free ($0), local Ollama model tag that merges Joseph's `josephdougherty483/qai2` with the 13th Chamber Universal Codex, QLink / Q-Token messaging, and a verified learning loop.

Ollama weights do not change during chat. "Evolving" here means:
1. local notes (`.md`, `.txt`, `.json`) are ingested as candidate facts;
2. each candidate must pass a quiz-verified retention gate (grounded verbatim in its source, quiz answer grounded and covering the fact, no secret-looking text) before it is kept;
3. for each prompt, only the top-K verified facts on the same topic are recalled and injected (never the whole memory);
4. verified facts and Codex Q&A export to instruction JSONL for periodic free local fine-tuning into a new Ollama tag.

## Files
- `../modelfiles/Modelfile.qai2-codex-evolve`: `FROM josephdougherty483/qai2` plus the Codex, QSAM, pi-digit, Fibonacci, figure-eight knot, QLink/Q-Token, memory, and claim-check system prompt.
- `codex_math.py`: pi digits (Machin), sequential pi-digit mapper, Fibonacci, figure-eight Alexander and Jones polynomials, Pi-Codex digits 1..9, Codex/QSAM encode/decode with roundtrip check.
- `evolve_codex.py`: SQLite + FTS5 memory, ingest, retention gate, topic recall, Codex tool injection, claim check, JSONL export, optional chat.
- `qlink_qtoken.py` and `QLINK_PROTOCOL.md`: QLink / Q-Token envelope, validation, and local HTTP bridge.
- `knowledge/universal_codex_notes.md`: starter notes for ingestion.
- `test_evolve_codex.py`: unit tests.

## Windows laptop (PowerShell)
```powershell
cd <path-to>\nexus-platform\qai2-codex-evolve
powershell -ExecutionPolicy Bypass -File .\build-qai2-codex.ps1
python evolve_codex.py --chat
```

## Linux
```bash
cd nexus-platform/qai2-codex-evolve
bash build-qai2-codex.sh
python3 evolve_codex.py --chat
```

## Manual model build
```bash
ollama pull josephdougherty483/qai2
ollama create qai2-codex-evolve -f ../modelfiles/Modelfile.qai2-codex-evolve
ollama run qai2-codex-evolve
```

## Learning loop commands
```bash
python evolve_codex.py --ingest knowledge            # add your own notes folders too
python evolve_codex.py --ingest knowledge --verify-with-model   # also quiz the local model
python evolve_codex.py --recall "figure-eight knot"
python evolve_codex.py --context "encode 0101 with QSAM"
python evolve_codex.py --ask "How does the pi-digit mapper work?"
python evolve_codex.py --export-jsonl               # writes qai2_codex_train.jsonl
python evolve_codex.py --stats
```

Environment: `OLLAMA_HOST` (default `http://localhost:11434`), `QAI2_MODEL` (default `qai2-codex-evolve`), `CODEX_MEMORY_DB`.

## QLink bridge
```bash
python qlink_qtoken.py serve
python qlink_qtoken.py send http://127.0.0.1:8787/qlink/message "hello from Cyril QAI" --to qai2-codex-evolve
```

## Tests
```bash
python -m unittest -v test_evolve_codex
```

Honesty notes: pi-digit, Fibonacci, and knot features are indexing/descriptor schemes, not evidence of physical prediction. Q-Token and QAS values are classical analogs. Quantum simulation stays local unless real hardware is explicitly requested. Deep answers get a claim check that flags numbers and certainty claims not supported by the prompt or verified context.

## Runtime v22 modules (merged)
- `runtime_v22/claim_ceiling_memory.py`: SHA-256 content-addressed IDs (`SHA256(title\\ninsight\\nsource)`), claim-ceiling gate (cards without a non-empty ceiling are quarantined, or rejected in strict mode), and Shannon-entropy-weighted retention `W0 * exp(-lambda * (1 + H_norm) * age_days)`.
- `runtime_v22/negentropy_router.py`: normalized negentropy `J = 1 - H(p)/log2(K)` over candidate scores. Route labels are neutral (`multimodal-cloud`, `fallback-cloud`) instead of the original third-party model names; the math is unchanged.
- `quantum_utils/decode_job_results.py`: stdlib-only decoder for SamplerV2 BitArray and v0.2 job result exports. Unlike the v22 original it needs no numpy and decodes every PUB and every BitArray field.

How they are wired into `evolve_codex.py`:
- Every retained fact gets a SHA-256 `content_id` and a `claim_ceiling`. Quiz-verified notes get a default ceiling saying they are grounded in their source only. Facts with an empty ceiling are never recalled or exported.
- Recall ranking multiplies relevance by the entropy-weighted retention, and each recall records topic hits.
- Recalled memories carry their claim ceiling into the injected context. When several recalled memories have similarly weak scores (normalized negentropy below 0.25), the memory block is marked uncertain.
- `--ingest-cards CARDS.json` ingests evolution cards; cards missing `claim_ceiling`/`ceiling` are quarantined (`--strict-ceiling` raises instead).
- `--prune-decayed [MIN]` marks facts whose retention fell below MIN (default 0.25) as decayed.
- `--decode-job RESULT.json` prints counts decoded from a job result export, offline.
- Older `codex_memory.db` files are migrated automatically.
