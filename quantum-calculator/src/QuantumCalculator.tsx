import React, { useCallback, useMemo, useRef, useState } from "react";
import { Activity, Atom, Play, Plus, RotateCcw, Timer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  GATES,
  GATE_NAMES,
  applyGate,
  assembleResult,
  circuitTemplates,
  createState,
  type CalcResult,
  type CircuitGate,
  type GateName,
} from "./engine";

function stamp(gates: CircuitGate[], start = 1): CircuitGate[] {
  return gates.map((gate, i) => ({ ...gate, qubits: [...gate.qubits], id: `g${start + i}` }));
}

function gateLabel(gate: CircuitGate): string {
  const [a, b] = gate.qubits;
  if (gate.name === "CX") return `CX  c${a} → t${b}`;
  if (gate.name === "Ry") return `Ry(${formatAngle(gate.theta)})  q${a}`;
  if (gate.name === "Rz") return `Rz(${formatAngle(gate.phi ?? gate.theta)})  q${a}`;
  return `${gate.name}  q${a}`;
}

function formatAngle(value: number | undefined): string {
  if (value == null || Number.isNaN(value)) return "0";
  const rounded = Math.round(value * 10000) / 10000;
  return String(rounded);
}

function formatMs(ms: number): string {
  if (ms < 1000) return `${ms.toFixed(2)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export default function QuantumTest() {
  const templates = useMemo(() => circuitTemplates(), []);
  const bell = templates[0];
  const seq = useRef(bell.gates.length + 1);
  const runId = useRef(0);

  const [templateId, setTemplateId] = useState(bell.id);
  const [nQubits, setNQubits] = useState(bell.nQubits);
  const [shots, setShots] = useState(bell.shots);
  const [gates, setGates] = useState<CircuitGate[]>(() => stamp(bell.gates));
  const [gateName, setGateName] = useState<GateName>("H");
  const [qubitA, setQubitA] = useState(0);
  const [qubitB, setQubitB] = useState(1);
  const [angle, setAngle] = useState(Math.PI / 2);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CalcResult | null>(null);

  const selected = templates.find((template) => template.id === templateId) ?? null;
  const spec = GATES[gateName];
  const qubitOptions = useMemo(() => Array.from({ length: Math.max(1, nQubits) }, (_, i) => i), [nQubits]);

  const markCustom = useCallback(() => setTemplateId("custom"), []);

  const loadTemplate = useCallback((id: string) => {
    const template = templates.find((item) => item.id === id);
    if (!template) return;
    runId.current += 1;
    setTemplateId(id);
    setNQubits(template.nQubits);
    setShots(template.shots);
    const next = stamp(template.gates, seq.current);
    seq.current += next.length;
    setGates(next);
    setQubitA(0);
    setQubitB(Math.min(1, template.nQubits - 1));
    setResult(null);
    setError(null);
    setProgress(null);
    setRunning(false);
  }, [templates]);

  const addGate = useCallback(() => {
    const gate: CircuitGate = {
      id: `g${seq.current++}`,
      name: gateName,
      qubits: spec.qubits === 2 ? [qubitA, qubitB] : [qubitA],
    };
    if (spec.parametric === "theta") gate.theta = angle;
    if (spec.parametric === "phi") gate.phi = angle;
    setGates((current) => [...current, gate]);
    markCustom();
    setResult(null);
  }, [angle, gateName, markCustom, qubitA, qubitB, spec.parametric, spec.qubits]);

  const clearGates = useCallback(() => {
    runId.current += 1;
    setGates([]);
    markCustom();
    setResult(null);
    setError(null);
    setProgress(null);
    setRunning(false);
  }, [markCustom]);

  const execute = useCallback(async () => {
    const id = ++runId.current;
    setRunning(true);
    setError(null);
    setResult(null);
    setProgress(gates.length === 0 ? 100 : 0);
    let simMs = 0;
    try {
      let state = createState(nQubits);
      const total = Math.max(gates.length, 1);
      let lastPaint = performance.now();
      for (let i = 0; i < gates.length; i++) {
        const started = performance.now();
        state = applyGate(state, gates[i]);
        simMs += performance.now() - started;
        if (performance.now() - lastPaint > 32 || i === gates.length - 1) {
          setProgress(Math.round(((i + 1) / total) * 100));
          await new Promise((resolve) => setTimeout(resolve, 0));
          lastPaint = performance.now();
          if (id !== runId.current) return;
        }
      }
      const measuredAt = performance.now();
      const next = assembleResult(state, shots, simMs);
      simMs += performance.now() - measuredAt;
      next.executionTimeMs = Math.round(simMs * 1000) / 1000;
      if (id !== runId.current) return;
      setResult(next);
      setProgress(100);
    } catch (err) {
      if (id !== runId.current) return;
      setError(err instanceof Error ? err.message : String(err));
      setProgress(null);
    } finally {
      if (id === runId.current) setRunning(false);
    }
  }, [gates, nQubits, shots]);

  const maxCount = result?.topStates.reduce((max, row) => Math.max(max, row.count), 0) ?? 0;

  return (
    <div className="qc-shell">
      <header className="qc-top">
        <div className="qc-brand">
          <div className="qc-mark" aria-hidden="true"><Atom /></div>
          <div>
            <h1>Quantum Calculator</h1>
            <p>Joseph Dougherty · 13th Chamber LLC</p>
          </div>
        </div>
        <a href="../">← Nexus hub</a>
      </header>

      <p className="qc-banner" data-testid="disclaimer">
        <strong>Local classical simulator.</strong> Gates run in this browser.
        Dense state vector for n ≤ 16. Sparse map of non-zero amplitudes for n &gt; 16.
        Nothing on this page is an IBM Quantum job, and there is no cloud backend, calibration feed, or hardware job id.
      </p>

      <div className="qc-grid">
        <section className="qc-card" aria-label="Circuit">
          <h2>Circuit</h2>
          <div className="templates" role="group" aria-label="Circuit templates">
            {templates.map((template) => (
              <Button
                key={template.id}
                variant="outline"
                size="sm"
                aria-pressed={templateId === template.id}
                onClick={() => loadTemplate(template.id)}
              >
                {template.name}
              </Button>
            ))}
          </div>
          <p className="note" data-testid="template-note">
            {selected ? selected.note : "Custom circuit. Edit qubits, shots, and gates, then execute locally."}
          </p>

          <div className="controls">
            <label>
              Qubits
              <input
                id="qubits"
                type="number"
                min={1}
                max={256}
                value={nQubits}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (!Number.isInteger(next)) return;
                  const width = Math.max(1, Math.min(256, next));
                  setNQubits(width);
                  setQubitA((q) => Math.min(q, width - 1));
                  setQubitB((q) => Math.min(q, width - 1));
                  markCustom();
                  setResult(null);
                }}
              />
            </label>
            <label>
              Shots
              <input
                id="shots"
                type="number"
                min={1}
                max={20000}
                value={shots}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (!Number.isInteger(next)) return;
                  setShots(Math.max(1, Math.min(20000, next)));
                  setResult(null);
                }}
              />
            </label>
          </div>

          <div className="add-row">
            <label>
              Gate
              <select value={gateName} onChange={(event) => setGateName(event.target.value as GateName)}>
                {GATE_NAMES.map((name) => (
                  <option key={name} value={name}>{name} — {GATES[name].detail}</option>
                ))}
              </select>
            </label>
            <label>
              {spec.qubits === 2 ? "Control" : "Qubit"}
              <select value={qubitA} onChange={(event) => setQubitA(Number(event.target.value))}>
                {qubitOptions.map((q) => <option key={q} value={q}>{q}</option>)}
              </select>
            </label>
            {spec.qubits === 2 && (
              <label>
                Target
                <select value={qubitB} onChange={(event) => setQubitB(Number(event.target.value))}>
                  {qubitOptions.map((q) => <option key={q} value={q}>{q}</option>)}
                </select>
              </label>
            )}
            {spec.parametric && (
              <label>
                {spec.parametric === "theta" ? "θ radians" : "φ radians"}
                <input
                  type="number"
                  step="any"
                  value={angle}
                  onChange={(event) => setAngle(Number(event.target.value))}
                />
              </label>
            )}
            <Button variant="outline" onClick={addGate}><Plus /> Add</Button>
          </div>

          {gates.length === 0 ? (
            <div className="gate-empty">No gates. Execute samples the all-zero state.</div>
          ) : (
            <ol className="gate-list" data-testid="gate-list">
              {gates.map((gate, index) => (
                <li key={gate.id ?? index}>
                  <span className="idx">{index + 1}</span>
                  <span style={{ flex: 1 }}>{gateLabel(gate)}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove gate ${index + 1}`}
                    onClick={() => {
                      setGates((current) => current.filter((item) => item.id !== gate.id));
                      markCustom();
                      setResult(null);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ol>
          )}

          <div className="row-actions">
            <Button data-testid="execute" onClick={execute} disabled={running}>
              <Play /> {running ? "Running" : "Execute"}
            </Button>
            <Button variant="danger" onClick={clearGates} disabled={running || gates.length === 0}>
              <RotateCcw /> Clear
            </Button>
            <span className="note">{gates.length} gates · {nQubits <= 16 ? "dense ≤ 16" : "sparse > 16"}</span>
          </div>
          {(running || progress != null) && <Progress value={progress} data-testid="progress" />}
          {error && <p className="alert" role="alert" data-testid="error">{error}</p>}
        </section>

        <section className="qc-card" aria-label="Results" data-testid="results">
          <h2>Results</h2>
          {!result && <p className="empty-results">Execute a circuit to sample bitstrings from the state prepared on this device.</p>}
          {result && (
            <>
              <div className="stats">
                <div className="stat">
                  <span>Engine</span>
                  <b data-testid="engine-mode">{result.isSparse ? "Sparse" : "Dense"}</b>
                  <em>{result.isSparse ? `map · ${result.activeStates} active` : `vector · ${result.hilbert} amplitudes`}</em>
                </div>
                <div className="stat">
                  <span>Active states</span>
                  <b data-testid="active-states">{result.activeStates}</b>
                  <em>n = {result.nQubits}</em>
                </div>
                <div className="stat">
                  <span><Activity style={{ width: 12, height: 12 }} /> Entropy</span>
                  <b data-testid="entropy">{result.vonNeumannEntropy.toFixed(6)} bit</b>
                  <em>von Neumann, from probabilities</em>
                </div>
                <div className="stat">
                  <span><Timer style={{ width: 12, height: 12 }} /> Time</span>
                  <b data-testid="time">{formatMs(result.executionTimeMs)}</b>
                  <em>{result.shots} shots</em>
                </div>
              </div>

              <div>
                <h2>Sampled counts</h2>
                <div className="hist" data-testid="counts">
                  {result.topStates.map((row) => (
                    <div className="hist-row" key={row.bitstring}>
                      <div>
                        <div className="bits">|{row.bitstring}⟩</div>
                        <div className="bar"><i style={{ width: `${maxCount ? (row.count / maxCount) * 100 : 0}%` }} /></div>
                      </div>
                      <div className="count">{row.count} · p {row.probability.toFixed(4)}</div>
                    </div>
                  ))}
                </div>
                {result.probabilitiesTruncated && (
                  <p className="note">The probability list is the largest amplitudes. Entropy still uses the full distribution.</p>
                )}
              </div>

              <div className="scores" data-testid="display-scores">
                <h3 className="warn">Prototype display scores</h3>
                <p className="note">
                  These are not measurements. escortSuppression, scoreFidelity, scoreDepthReduction, chamberScore, and chshS are constants.
                  nEffective is round(n × 1.76). quantumAdvantage is min(1000, 1.85^(n/10)). They do not come from the sampled state.
                </p>
                <dl className="score-grid">
                  <div><dt>escortSuppression</dt><dd>{result.escortSuppression}</dd></div>
                  <div><dt>scoreFidelity</dt><dd>{result.scoreFidelity}</dd></div>
                  <div><dt>scoreDepthReduction</dt><dd>{result.scoreDepthReduction}</dd></div>
                  <div><dt>chamberScore</dt><dd>{result.chamberScore}</dd></div>
                  <div><dt>chshS</dt><dd>{result.chshS}</dd></div>
                  <div><dt>nEffective</dt><dd>{result.nEffective}</dd></div>
                  <div><dt>quantumAdvantage</dt><dd>{result.quantumAdvantage.toFixed(4)}</dd></div>
                </dl>
              </div>
            </>
          )}
        </section>
      </div>
      <footer className="qc-foot">13th Chamber LLC · state vector prepared and sampled locally</footer>
    </div>
  );
}
