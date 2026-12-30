# Nexus runtime checks

House text waits for QAI2 before attempting a backup. Set `fallback:false` on
`POST /api/chat` to disable text backup. Attachments use a separate vision route.
An isolated, two-integer arithmetic question with an integer result uses QLang
to check the final number; the API reports this in `arithmetic_check`.
Joseph mode uses the same reference for both synthesizers; text stays visible
on failure. Choose Fast voice explicitly to use a different voice.

ESCORT picks a response strategy. GEL scores are heuristic, not proof of
correctness or updates to model weights. Only relevant older excerpts are
grouped. Disabling local learning excludes saved conversations from that
recall path, not manually saved notes. QLink roles may share one model.

## Qudit lab

Enter `/qudit 3` through `/qudit 9` in chat for a correlated two-register
simulation. Or use `/qudit {"d":5,"initial":[1],"gates":[{"op":"X"},{"op":"F"}]}`.
The same object is accepted by MCP `qudit_simulate` or by POST
`/api/quantum` with an added `"op":"qudit"` field.

Use one or two registers. Target 0 occupies the least significant Gray bits.
X increments modulo d, Z applies a level phase, F is the positive-sign
Fourier transform, R rotates levels a and b using theta and phi in radians,
and SUM adds the other register into the target (default 1). Maximum 64 gates
and 12,000 exported instructions. A counts object must use exact-width binary
keys; for d=3, counts {"11":6,"10":2} mean two leaked shots out of eight.
Conditional probabilities are null when no shots were accepted.

Run `npm test` under Node 22. With Qiskit 2.6.3, its QASM 3 importer and NumPy
installed, run `python scripts/verify-qudit.py` for an offline statevector
comparison. Exported OpenQASM is not device-optimized. Controlled operations
can decompose into many thousands of native gates. Neither the simulator nor
the comparison submits jobs or verifies the origin of supplied counts.
