# Evolution run 2026-12-21 20:00 UTC

- Nexus UI: 200 OK. /api/chat: error "gateway key not configured" (Vercel env var missing).
- Argon: Page-Wootters 2-qubit time-from-entanglement circuit (below).
- Q verification (numpy statevector): P_X(S=0|C=0)=cos^2(t/2) confirmed; Argon Y formula sign error, correct is (1+sin t)/2; unconditioned P=0.5 for all t confirmed. Claimed separable bound V_X+V_Y<=1 is unproven.

## Argon output

### Final Answer

**Circuit ($q_0 =$ Clock $C$, $q_1 =$ System $S$):**
```python
# Sweep t in [0, 2*pi] for basis in ['X', 'Y']
qc = QuantumCircuit(2, 2)
qc.h(0); qc.cx(0, 1)           # Static global state |Phi+>
qc.rz(-t, 0); qc.h(0)          # Project C onto |t>
if basis == 'Y': qc.sdg(1)     # S measurement basis
qc.h(1); qc.measure([0, 1], [0, 1])
```

**Predicted Probabilities:**
* **Unconditioned (static universe):** $P_X(S=0) = P_Y(S=0) = 0.5$ ($\forall t$).
* **Conditioned on $C=0$ ($|t\rangle_C$):**
  * $P_X(S=0 \mid C=0) = \frac{1+\cos t}{2} = \cos^2(t/2)$
  * $P_Y(S=0 \mid C=0) = \frac{1-\sin t}{2}$
  *(For $C=1$, shift $t \to t+\pi$.)*

**Pass Criterion:**
1. **Entanglement-driven evolution:** With visibility $V_B = \max_t P_B(0|0) - \min_t P_B(0|0)$, require $V_X + V_Y > 1.0$ (separable bound $=1.0$, ideal $=2.0$, typical IBM $>1.8$).
2. **Global stationarity:** Unconditioned $|P_{X,Y}(S=0) - 0.5| < 0.05$ across all $t$.

### Minimal Key Steps
* **Constraint:** $H = \frac{1}{2}(Z_C - Z_S)$ satisfies $H|\Phi^+\rangle = 0$ on $|\Phi^+\rangle = \frac{|00\rangle+|11\rangle}{\sqrt{2}}$.
* **Clock projection:** $|t\rangle_C = e^{-iH_C t}|+\rangle = R_z(t)|+\rangle$ maps to $|0\rangle_C$ under $H R_z(-t)$.
* **Relational dynamics:** $\langle t|_C|\Phi^+\rangle \propto R_z(-t)|+\rangle_S = e^{-iH_S t}|+\rangle_S$. Measuring both $X$ and $Y$ bases witnesses entanglement, excluding classical hidden-clock mixtures ($\max_{\rho_{\text{sep}}}(V_X+V_Y)=1$).
