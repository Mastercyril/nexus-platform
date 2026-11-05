import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Atom, Play, Plus, RotateCcw, Timer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  DEFAULT_QSAM_BITS,
  GATES,
  GATE_NAMES,
  applyGate,
  assembleResult,
  circuitTemplates,
  codexGates,
  createState,
  qsamBitGates,
  qsamKernel12Gates,
  type CalcResult,
  type CircuitGate,
  type CircuitTemplate,
  type GateName,
} from "./engine";
import { buildHistogram, type HistogramModel } from "./histogram";

const EXAMPLE_BACKEND_IDS = ["ibm_fez", "ibm_kingston", "ibm_marrakesh", "ibm_boston", "ibm_pittsburgh"];
const BIT_TEMPLATES = new Set(["qsam-kernel-12", "qsam-bits", "codex-8"]);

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

function cleanBits(value: string): string {
  return value.replace(/[^01]/g, "").slice(0, 64);
}

function gatesFor(template: CircuitTemplate, bits: string): CircuitGate[] {
  const cleaned = cleanBits(bits) || "0";
  if (template.id === "qsam-kernel-12") return qsamKernel12Gates(cleaned);
  if (template.id === "qsam-bits") return qsamBitGates(cleaned);
  if (template.id === "codex-8") return codexGates(cleaned);
  return template.gates;
}

function widthFor(template: CircuitTemplate, bits: string): number {
  if (template.id === "qsam-kernel-12") return 12;
  if (template.id === "qsam-bits" || template.id === "codex-8") return Math.max(1, cleanBits(bits).length || 1);
  return template.nQubits;
}

interface IbmBackend {
  name: string;
  status?: string;
  simulator?: boolean;
  nQubits?: number | null;
}

async function readApi(response: Response): Promise<Record<string, unknown>> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok && data.ok !== false && !data.error) {
    return { ok: false, error: `Request failed (${response.status}). No counts were invented.` };
  }
  return data as Record<string, unknown>;
}

export default function QuantumTest() {
  const templates = useMemo(() => circuitTemplates(), []);
  const bell = templates[0];
  const seq = useRef(bell.gates.length + 1);
  const runId = useRef(0);

  const [templateId, setTemplateId] = useState(bell.id);
  const [bits, setBits] = useState(DEFAULT_QSAM_BITS);
  const [nQubits, setNQubits] = useState(bell.nQubits);
  const [shots, setShots] = useState(bell.shots);
  const [gates, setGates] = useState<CircuitGate[]>(() => stamp(bell.gates));
  const [gateName, setGateName] = useState<GateName>("H");
  const [qubitA, setQubitA] = useState(0);
  const [qubitB, setQubitB] = useState(1);
  const [angle, setAngle] = useState(Math.PI / 2);
  const [mode, setMode] = useState<"local" | "ibm">("local");
  const [confirmIbm, setConfirmIbm] = useState(false);
  const [backendId, setBackendId] = useState("");
  const [backends, setBackends] = useState<IbmBackend[]>([]);
  const [setupMessage, setSetupMessage] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CalcResult | null>(null);
  const [histogram, setHistogram] = useState<HistogramModel | null>(null);

  const selected = templates.find((template) => template.id === templateId) ?? null;
  const spec = GATES[gateName];
  const qubitOptions = useMemo(() => Array.from({ length: Math.max(1, nQubits) }, (_, i) => i), [nQubits]);
  const backendReady = backendId.trim().length > 0;

  const clearOutcome = useCallback(() => {
    setResult(null);
    setHistogram(null);
    setError(null);
    setProgress(null);
  }, []);

  const markCustom = useCallback(() => setTemplateId("custom"), []);

  const loadTemplate = useCallback((id: string) => {
    const template = templates.find((item) => item.id === id);
    if (!template) return;
    runId.current += 1;
    const nextGates = gatesFor(template, bits);
    const width = widthFor(template, bits);
    setTemplateId(id);
    setNQubits(width);
    setShots(template.shots);
    const stamped = stamp(nextGates, seq.current);
    seq.current += stamped.length;
    setGates(stamped);
    setQubitA(0);
    setQubitB(Math.min(1, width - 1));
    setConfirmIbm(false);
    setResult(null);
    setHistogram(null);
    setError(null);
    setProgress(null);
    setRunning(false);
  }, [bits, templates]);

  const onBits = useCallback((value: string) => {
    const next = cleanBits(value);
    setBits(next);
    setConfirmIbm(false);
    if (!BIT_TEMPLATES.has(templateId)) return;
    const template = templates.find((item) => item.id === templateId);
    if (!template) return;
    const nextGates = gatesFor(template, next);
    const width = widthFor(template, next);
    const stamped = stamp(nextGates, seq.current);
    seq.current += stamped.length;
    setGates(stamped);
    setNQubits(width);
    setQubitA(0);
    setQubitB(Math.min(1, Math.max(0, width - 1)));
    setResult(null);
    setHistogram(null);
  }, [templateId, templates]);

  useEffect(() => {
    if (mode !== "ibm") return;
    let cancel = false;
    (async () => {
      try {
        const data = await readApi(await fetch("/api/quantum"));
        if (cancel) return;
        const configured = Boolean(data.configured);
        setSetupMessage(configured ? null : String(data.setup || data.error || "Set IBM_QUANTUM_TOKEN on Vercel."));
        if (!configured) {
          setBackends([]);
          return;
        }
        const listed = await readApi(await fetch("/api/quantum?op=backends"));
        if (cancel) return;
        if (listed.ok === false) {
          setSetupMessage(String(listed.error || "Could not list IBM backends."));
          return;
        }
        const rows = Array.isArray(listed.backends) ? listed.backends as IbmBackend[] : [];
        setBackends(rows);
        setBackendId((current) => current || rows[0]?.name || "");
      } catch (err) {
        if (!cancel) setSetupMessage(err instanceof Error ? err.message : "Could not reach /api/quantum.");
      }
    })();
    return () => {
      cancel = true;
    };
  }, [mode]);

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
    setConfirmIbm(false);
    clearOutcome();
  }, [angle, clearOutcome, gateName, markCustom, qubitA, qubitB, spec.parametric, spec.qubits]);

  const clearGates = useCallback(() => {
    runId.current += 1;
    setGates([]);
    markCustom();
    setConfirmIbm(false);
    setRunning(false);
    clearOutcome();
  }, [clearOutcome, markCustom]);

  const showIbm = useCallback((data: Record<string, unknown>, id: number) => {
    if (id !== runId.current) return;
    const model = (data.histogram as HistogramModel | null) || buildHistogram({
      path: "ibm",
      backend: typeof data.backend === "string" ? data.backend : backendId.trim(),
      jobId: typeof data.jobId === "string" ? data.jobId : null,
      status: typeof data.status === "string" ? data.status : null,
      counts: (data.result as { counts?: Record<string, number> } | null)?.counts || null,
      error: typeof data.error === "string" ? data.error : null,
      shots,
      nQubits,
    });
    setHistogram(model);
    setResult(null);
    setError(model.kind === "error" ? model.message : null);
    if (model.kind !== "pending") setRunning(false);
  }, [backendId, nQubits, shots]);

  const execute = useCallback(async () => {
    const id = ++runId.current;
    setRunning(true);
    setError(null);
    setResult(null);
    setHistogram(null);
    setProgress(mode === "ibm" ? null : gates.length === 0 ? 100 : 0);
    if (mode === "local") {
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
        setHistogram(buildHistogram({
          path: "local-simulator",
          counts: next.counts,
          probabilities: next.probabilities,
          entropy: next.vonNeumannEntropy,
          shots: next.shots,
          nQubits: next.nQubits,
          isSparse: next.isSparse,
          activeStates: next.activeStates,
          executionTimeMs: next.executionTimeMs,
          status: "completed",
        }));
        setProgress(100);
      } catch (err) {
        if (id !== runId.current) return;
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        setHistogram(buildHistogram({
          path: "local-simulator",
          error: message,
          nQubits,
          shots,
          isSparse: nQubits > 16,
        }));
        setProgress(null);
      } finally {
        if (id === runId.current) setRunning(false);
      }
      return;
    }

    try {
      const data = await readApi(await fetch("/api/quantum", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "ibm",
          confirm: true,
          backend: backendId.trim(),
          nQubits,
          shots,
          gates: gates.map(({ name, qubits, theta, phi }) => ({ name, qubits, theta, phi })),
        }),
      }));
      if (id !== runId.current) return;
      showIbm(data, id);
      const model = data.histogram as HistogramModel | undefined;
      const jobId = typeof data.jobId === "string" ? data.jobId : model?.jobId;
      if (!jobId || model?.kind === "counts" || model?.kind === "error" || data.ok === false) {
        if (id === runId.current) setRunning(false);
        return;
      }
      for (let attempt = 0; attempt < 40; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        if (id !== runId.current) return;
        const params = new URLSearchParams({
          op: "job",
          id: jobId,
          backend: backendId.trim(),
          nQubits: String(nQubits),
          shots: String(shots),
        });
        const polled = await readApi(await fetch(`/api/quantum?${params}`));
        if (id !== runId.current) return;
        showIbm(polled, id);
        const next = polled.histogram as HistogramModel | undefined;
        if (next?.kind === "counts" || next?.kind === "error" || polled.ok === false) return;
      }
      if (id !== runId.current) return;
      setHistogram((current) => current && current.kind === "pending"
        ? { ...current, message: `${current.message || ""} Polling stopped. Use Check job. No counts were invented.`.trim() }
        : current);
      setRunning(false);
    } catch (err) {
      if (id !== runId.current) return;
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      setHistogram(buildHistogram({ path: "ibm", backend: backendId.trim(), error: message, nQubits, shots }));
      setRunning(false);
    }
  }, [backendId, gates, mode, nQubits, shots, showIbm]);

  const checkJob = useCallback(async () => {
    if (!histogram?.jobId) return;
    const id = runId.current;
    setRunning(true);
    const params = new URLSearchParams({
      op: "job",
      id: histogram.jobId,
      backend: histogram.backend || backendId.trim(),
      nQubits: String(nQubits),
      shots: String(shots),
    });
    const data = await readApi(await fetch(`/api/quantum?${params}`));
    showIbm(data, id);
  }, [backendId, histogram, nQubits, shots, showIbm]);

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

      <div className="mode-toggle" role="radiogroup" aria-label="Execution path">
        <Button data-testid="mode-local" variant="outline" aria-pressed={mode === "local"} onClick={() => {
          runId.current += 1;
          setMode("local");
          setRunning(false);
          setConfirmIbm(false);
          clearOutcome();
        }}>
          Local simulator
        </Button>
        <Button data-testid="mode-ibm" variant="outline" aria-pressed={mode === "ibm"} onClick={() => {
          runId.current += 1;
          setMode("ibm");
          setRunning(false);
          setConfirmIbm(false);
          clearOutcome();
        }}>
          IBM Quantum
        </Button>
      </div>

      {mode === "local" ? (
        <p className="qc-banner" data-testid="disclaimer">
          <strong>Local simulator.</strong> Gates run in this browser.
          Dense state vector for n ≤ 16. Sparse map of non-zero amplitudes for n &gt; 16.
          A local run is not an IBM Quantum job.
        </p>
      ) : (
        <p className="qc-banner" data-testid="disclaimer">
          <strong>IBM Quantum.</strong> Submit sends the circuit to the backend id below and can spend quota.
          The token stays in the server environment. This page never receives it. Finished counts are labeled IBM · backend.
        </p>
      )}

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
            {selected ? selected.note : "Custom circuit. Edit qubits, shots, and gates, then run."}
          </p>
          <p className="note">
            QSAM-12 and QSAM-20 keep this calculator&apos;s Ry/Rz angles, CX ladder, and CACP prefix.
            QSAM kernel 12 and QSAM bits use the kernel.js / engines.js weighted angles. Codex 8 uses the prompts.js g = 1.058 angle.
            SCORE and ESCORT figures, when shown, are prototype display scores. No RTC protocol is defined in this repo.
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
                  setConfirmIbm(false);
                  clearOutcome();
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
                  setConfirmIbm(false);
                  clearOutcome();
                }}
              />
            </label>
            {BIT_TEMPLATES.has(templateId) && (
              <label>
                Bits
                <input
                  data-testid="bits"
                  inputMode="numeric"
                  value={bits}
                  onChange={(event) => onBits(event.target.value)}
                />
              </label>
            )}
          </div>

          {mode === "ibm" && (
            <div className="ibm-box" data-testid="ibm-panel">
              <p className="warn-box" data-testid="ibm-warning">
                This spends IBM Quantum quota or credits. It is not the local simulator.
                This route submits at most 32 qubits, 400 gates, and 8192 shots.
              </p>
              {setupMessage && <p className="alert" role="alert">{setupMessage}</p>}
              {backends.length > 0 && (
                <label>
                  Account backends
                  <select
                    data-testid="backend-select"
                    value={backends.some((item) => item.name === backendId) ? backendId : ""}
                    onChange={(event) => {
                      setBackendId(event.target.value);
                      setConfirmIbm(false);
                    }}
                  >
                    <option value="">Choose a listed backend</option>
                    {backends.map((item) => (
                      <option key={item.name} value={item.name}>
                        {item.name} · {item.simulator ? "simulator" : "hardware"} · {item.status || "status unknown"}
                        {item.nQubits ? ` · ${item.nQubits}q` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Backend id
                <input
                  data-testid="backend-id"
                  list="ibm-backend-examples"
                  value={backendId}
                  placeholder="ibm_fez or a simulator id"
                  onChange={(event) => {
                    setBackendId(event.target.value);
                    setConfirmIbm(false);
                  }}
                />
              </label>
              <datalist id="ibm-backend-examples">
                {EXAMPLE_BACKEND_IDS.map((name) => <option key={name} value={name} />)}
              </datalist>
              <p className="note">Suggestions are examples, not a live inventory. Type any backend id your instance accepts, including a simulator.</p>
              <label className="confirm">
                <input
                  data-testid="ibm-confirm"
                  type="checkbox"
                  checked={confirmIbm}
                  onChange={(event) => setConfirmIbm(event.target.checked)}
                />
                I want to submit this circuit to IBM Quantum.
              </label>
            </div>
          )}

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
            <div className="gate-empty">No gates. A local run samples the all-zero state.</div>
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
                      setConfirmIbm(false);
                      clearOutcome();
                    }}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ol>
          )}

          <div className="row-actions">
            <Button
              data-testid="execute"
              onClick={execute}
              disabled={running || (mode === "ibm" && (!confirmIbm || !backendReady))}
            >
              <Play /> {running ? "Running" : mode === "ibm" ? "Submit to IBM Quantum" : "Execute locally"}
            </Button>
            <Button variant="danger" onClick={clearGates} disabled={running || gates.length === 0}>
              <RotateCcw /> Clear
            </Button>
            <span className="note">{gates.length} gates · {mode === "ibm" ? "IBM" : nQubits <= 16 ? "dense ≤ 16" : "sparse > 16"}</span>
          </div>
          {(running || progress != null) && <Progress value={progress} data-testid="progress" />}
          {error && histogram?.kind !== "error" && <p className="alert" role="alert" data-testid="error">{error}</p>}
        </section>

        <section className="qc-card" aria-label="Results" data-testid="results">
          <h2>Results</h2>
          {!histogram && (
            <p className="empty-results" data-testid="result-message">
              {running
                ? (mode === "ibm" ? "Submitting to IBM Quantum…" : "Running the local simulator…")
                : "No results."}
            </p>
          )}
          {histogram && (
            <>
              <p className="hist-title" data-testid="hist-title">{histogram.title}</p>
              {histogram.jobId && (
                <p className="job-line" data-testid="job-id">Job {histogram.jobId}{histogram.status ? ` · ${histogram.status}` : ""}</p>
              )}
              {histogram.kind !== "counts" && (
                <p className={histogram.kind === "error" ? "alert" : "empty-results"} role={histogram.kind === "error" ? "alert" : "status"} data-testid="result-message">
                  {histogram.message || "No results."}
                </p>
              )}
              {histogram.kind === "pending" && (
                <Button variant="outline" data-testid="check-job" onClick={checkJob} disabled={running}>Check job</Button>
              )}
              {histogram.kind === "counts" && (
                <>
                  <div className="stats">
                    <div className="stat">
                      <span>Path</span>
                      <b data-testid="engine-mode">{histogram.path === "ibm" ? "IBM" : histogram.engine === "sparse" ? "Sparse" : "Dense"}</b>
                      <em>
                        {histogram.path === "ibm"
                          ? (histogram.backend || "IBM Quantum")
                          : histogram.engine === "sparse"
                            ? `map · ${histogram.activeStates} active`
                            : `vector · n = ${histogram.nQubits}`}
                      </em>
                    </div>
                    <div className="stat">
                      <span>Outcomes</span>
                      <b data-testid="active-states">{histogram.activeStates ?? histogram.rows.length}</b>
                      <em>n = {histogram.nQubits}</em>
                    </div>
                    <div className="stat">
                      <span><Activity style={{ width: 12, height: 12 }} /> Entropy</span>
                      <b data-testid="entropy">{histogram.entropy == null ? "—" : `${histogram.entropy.toFixed(6)} bit`}</b>
                      <em>{histogram.entropyLabel}</em>
                    </div>
                    <div className="stat">
                      <span><Timer style={{ width: 12, height: 12 }} /> {histogram.executionTimeMs == null ? "Status" : "Time"}</span>
                      <b data-testid="time">{histogram.executionTimeMs == null ? (histogram.status || "done") : formatMs(histogram.executionTimeMs)}</b>
                      <em>{histogram.shots} shots</em>
                    </div>
                  </div>
                  <div>
                    <h2>Sampled counts</h2>
                    <div className="hist" data-testid="counts">
                      {histogram.rows.map((row) => (
                        <div className="hist-row" key={row.bitstring}>
                          <div>
                            <div className="bits">|{row.bitstring}⟩</div>
                            <div className="bar"><i style={{ width: `${row.widthPct}%` }} /></div>
                          </div>
                          <div className="count">{row.count} · p {row.probability.toFixed(4)}</div>
                        </div>
                      ))}
                    </div>
                    {histogram.truncated && (
                      <p className="note">Showing the 12 largest counts. Entropy still uses the full distribution.</p>
                    )}
                  </div>
                </>
              )}
              {result && histogram.path === "local-simulator" && histogram.kind === "counts" && (
                <div className="scores" data-testid="display-scores">
                  <h3 className="warn">Prototype display scores</h3>
                  <p className="note">
                    These are not measurements and not IBM results. escortSuppression, scoreFidelity, scoreDepthReduction, chamberScore, and chshS are constants.
                    nEffective is round(n × 1.76). quantumAdvantage is min(1000, 1.85^(n/10)).
                    The kernel.js SCORE gate (PASS at 0.72) is a separate chat check.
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
              )}
            </>
          )}
        </section>
      </div>
      <footer className="qc-foot">
        {mode === "ibm"
          ? "13th Chamber LLC · IBM results are labeled with the backend. The API token is server-side only."
          : "13th Chamber LLC · local classical simulator. Not an IBM Quantum job."}
      </footer>
    </div>
  );
}
