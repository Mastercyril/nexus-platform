# Universal Codex notes (13th Chamber LLC)

The Universal Codex maps each classical bit to a rotation angle with theta_i = bit_i * pi/2 + g_f * pi/8.
The default gravitational factor used by QAI2 Q-Tokens is g_f = 1.058.
QSAM uses position-dependent weights: theta_i = b_i * pi/2 + g_i * pi/8, g_i = 1 / (w_i^2 + 0.1), w_i = (i+1) / n.
Decoding recovers each bit with bit_i = clip(round((theta_i - g * pi/8) / (pi/2)), {0, 1}).
The pi-digit sequential mapper assigns catalog entry i the i-th digit of pi, so Sun maps to 3, Mercury to 1, and Venus to 4.
The figure-eight knot 4_1 has Alexander polynomial Delta_41(t) = -t + 3 - t^-1 and determinant 5.
The Fibonacci ratio F(i+1)/F(i) approaches the golden ratio phi = 1.618034 as i grows.
QLink connects QAI2 with Cyril QAI and the Nexus apps using Q-Token angle envelopes over a local bridge.
Quantum simulations run locally by default and use real quantum hardware only when explicitly requested.
