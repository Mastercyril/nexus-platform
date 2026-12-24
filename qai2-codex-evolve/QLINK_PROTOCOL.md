# QLink / Q-Token protocol for qai2-codex-evolve

Local, $0, stdlib-only HTTP/JSON bridge that lets `qai2-codex-evolve` exchange messages with Cyril QAI and the Nexus Android/desktop apps using Joseph's Q-Token angle encoding.

## Sources inspected (read-only)
- Drive `qtoken.py`: Q-Token = first 16 bits of SHA-256(word), `theta = bit*pi/2 + g_f*pi/8`, `g_f = 1.058`, `alpha = cos(theta/2)`, `beta = sin(theta/2)`, fidelity proxy, adjacent-beta entanglement score, QAS analog.
- Drive `qtoken.js` (QAI2 v11): `g_f = 0.6180339887`, FNV-1a 32-bit hash of the lowercase word, 8 bits LSB first.
- Drive `qsam.py`, `pi_codex/pi_codex_1to9.py`: QSAM weights, optional `cosmo` factor, Pi-Codex digit weights.
- `qlink/codex.py`, `qlink/bridge.py`, `qlink/awareness.py`: Codex encode/decode, `codex.py` state `cos(theta/2)|0> + e^{i theta} sin(theta/2)|1>`, metric `g_f = |trace(g)|/dim`, bridge `Q(v) = tensor R_y(theta_i)|0>` with min-max angle normalization, `<Z_i>` readout, `A_quantum = QAS*F/(1+S)`.
- `qai2-v21/engine/qtoken.py`, `qlink.py`, `attention.py`.
- Cyril QAI Android app (`Quantum-Supremacy--main`): mentions QLINK as state communication between Cyril-QAI and QTwin nodes, but contains no message or handshake format.

No file defines a wire handshake. The envelope below keeps Joseph's Q-Token math exactly and adds the minimum framing needed for verified delivery.

## Envelope
```json
{
  "protocol": "qlink-qtoken",
  "version": "1.0",
  "type": "hello | hello-ack | message | ack | error",
  "id": "<hex>",
  "reply_to": null,
  "from": "cyril-qai",
  "to": "qai2-codex-evolve",
  "ts": 1798000000.0,
  "payload": "message text",
  "payload_sha256": "<sha256 of payload>",
  "qtoken_words": [ { "text": "message", "bits": [...16 hash bits...], "thetas": [...], "alphas": [...], "betas": [...], "g_factors": [...], "g_f": 1.058, "mode": "codex", "roundtrip_ok": true } ],
  "qtoken_payload": { "bits": [...UTF-8 bits...], "thetas": [...], "g_factors": [...], "mode": "codex | qsam" },
  "qlink": { "qas_analog": 0.0 }
}
```

## Handshake
1. Peer POSTs a `hello` envelope to `/qlink/handshake`.
2. Bridge validates it and replies with `hello-ack` (`reply_to` = hello id) carrying protocol, version, accepted types, modes, `g_f`, and `echo_sha256`.
3. Peers exchange `message` envelopes on `/qlink/message`; the bridge replies with `ack`.
4. `/qlink/validate` validates any envelope without acting on it. `GET /qlink/health` reports protocol and peer.

## Validation (deterministic)
- protocol/type/id/from/to present and known;
- `payload_sha256` equals SHA-256(payload);
- `qtoken_payload.thetas` decode with `bit = clip(round((theta - g*pi/8)/(pi/2)), 0, 1)` to the stored bits, which equal the UTF-8 bits of payload, and decode back to the same text;
- every word Q-Token roundtrips and its bits equal the SHA-256 prefix of its word.

Any tampering with payload, angles, or hash fails validation.

## Run
```
python qlink_qtoken.py serve            # http://127.0.0.1:8787/qlink
python qlink_qtoken.py encode "hello" --type hello
python qlink_qtoken.py send http://127.0.0.1:8787/qlink/message "hello Nexus"
```
The server binds to 127.0.0.1 by default. Exposing it on a network is a deliberate choice and adds no authentication, so keep it local.
