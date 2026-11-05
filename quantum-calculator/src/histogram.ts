// Chart model shared by the Quantum Calculator page and /api/quantum.
// One row is one bar. Qubit 0 is the leftmost bit, matching the local engine.

export type HistogramPath = "local-simulator" | "ibm";
export type HistogramKind = "empty" | "pending" | "error" | "counts";

export interface HistogramRow {
  bitstring: string;
  count: number;
  probability: number;
  widthPct: number;
}

export interface HistogramModel {
  title: string;
  path: HistogramPath;
  jobId: string | null;
  status: string | null;
  backend: string | null;
  rows: HistogramRow[];
  entropy: number | null;
  entropyLabel: string;
  shots: number;
  nQubits: number;
  engine: "dense" | "sparse" | null;
  activeStates: number | null;
  executionTimeMs: number | null;
  empty: boolean;
  message: string | null;
  kind: HistogramKind;
  truncated: boolean;
}

export interface HistogramInput {
  path?: HistogramPath | string | null;
  backend?: string | null;
  jobId?: string | null;
  status?: string | null;
  counts?: Record<string, number> | null;
  probabilities?: Record<string, number> | null;
  entropy?: number | null;
  shots?: number | null;
  nQubits?: number | null;
  isSparse?: boolean | null;
  activeStates?: number | null;
  executionTimeMs?: number | null;
  error?: string | null;
  message?: string | null;
}

const ROW_CAP = 12;

export function isTerminalStatus(status: string | null | undefined): boolean {
  return /^(completed|done|success|failed|cancelled|canceled|error)$/i.test(status || "");
}

export function isSuccessStatus(status: string | null | undefined): boolean {
  return /^(completed|done|success)$/i.test(status || "");
}

export function histogramTitle(path: HistogramPath, backend?: string | null): string {
  if (path === "ibm") return `IBM · ${backend?.trim() || "unspecified backend"}`;
  return "Local simulator";
}

export function shannonFromCounts(counts: Record<string, number>): number {
  let total = 0;
  for (const count of Object.values(counts)) if (count > 0) total += count;
  if (total <= 0) return 0;
  let entropy = 0;
  for (const count of Object.values(counts)) {
    if (count <= 0) continue;
    const p = count / total;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

export function buildHistogram(input: HistogramInput): HistogramModel {
  const path: HistogramPath = input.path === "ibm" ? "ibm" : "local-simulator";
  const backend = input.backend?.trim() || null;
  const title = histogramTitle(path, backend);
  const jobId = input.jobId?.trim() || null;
  const status = input.status?.trim() || null;
  const base = {
    title,
    path,
    jobId,
    status,
    backend,
    shots: input.shots ?? 0,
    nQubits: input.nQubits ?? 0,
    engine: path === "local-simulator" && typeof input.isSparse === "boolean" ? (input.isSparse ? "sparse" : "dense") : null,
    executionTimeMs: input.executionTimeMs ?? null,
  } as const;

  if (input.error) {
    return {
      ...base,
      engine: path === "local-simulator" ? base.engine : null,
      rows: [],
      entropy: null,
      entropyLabel: "",
      activeStates: null,
      empty: true,
      message: input.error,
      kind: "error",
      truncated: false,
    };
  }

  const counts = positiveCounts(input.counts);
  const probabilities = input.probabilities || null;
  const hasCounts = counts != null && Object.keys(counts).length > 0;
  if (!hasCounts) {
    const failed = path === "ibm" && /^(failed|cancelled|canceled|error)/i.test(status || "");
    const pending = path === "ibm" && /^(queued|running|pending|validating|initializing)/i.test(status || "");
    const message = input.message
      || (pending
        ? `Job ${jobId || "(no id)"} is ${status || "pending"}. Counts appear when IBM finishes. No counts were invented.`
        : failed
          ? `IBM job ${jobId || "(no id)"} ${status}. No counts were invented.`
          : "No results.");
    return {
      ...base,
      rows: [],
      entropy: null,
      entropyLabel: "",
      activeStates: null,
      empty: true,
      message,
      kind: pending ? "pending" : failed ? "error" : "empty",
      truncated: false,
    };
  }

  const shotTotal = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const keys = new Set<string>([...Object.keys(counts), ...Object.keys(probabilities || {})]);
  const ranked = [...keys].map((bitstring) => {
    const count = counts[bitstring] ?? 0;
    const probability = probabilities?.[bitstring] ?? (shotTotal > 0 ? count / shotTotal : 0);
    return { bitstring, count, probability };
  });
  ranked.sort((a, b) => b.count - a.count || b.probability - a.probability || (a.bitstring < b.bitstring ? -1 : 1));
  const visible = ranked.filter((row) => row.count > 0 || row.probability > 0);
  const maxCount = visible.reduce((max, row) => Math.max(max, row.count), 0);
  const maxP = visible.reduce((max, row) => Math.max(max, row.probability), 0);
  const rows: HistogramRow[] = visible.slice(0, ROW_CAP).map((row) => ({
    bitstring: row.bitstring,
    count: row.count,
    probability: row.probability,
    widthPct: maxCount > 0 ? (row.count / maxCount) * 100 : maxP > 0 ? (row.probability / maxP) * 100 : 0,
  }));
  const entropy = input.entropy ?? shannonFromCounts(counts);
  return {
    ...base,
    shots: input.shots && input.shots > 0 ? input.shots : shotTotal,
    rows,
    entropy,
    entropyLabel: path === "ibm" ? "Shannon, from shot counts" : "von Neumann, from the state",
    activeStates: input.activeStates ?? visible.length,
    empty: rows.length === 0,
    message: rows.length === 0 ? "No results." : null,
    kind: rows.length === 0 ? "empty" : "counts",
    truncated: visible.length > ROW_CAP,
  };
}

function positiveCounts(counts: Record<string, number> | null | undefined): Record<string, number> | null {
  if (!counts) return null;
  const out: Record<string, number> = {};
  for (const [bitstring, count] of Object.entries(counts)) {
    if (typeof count === "number" && Number.isFinite(count) && count > 0) out[bitstring] = count;
  }
  return Object.keys(out).length ? out : null;
}

/** Plain-text snapshot of the chart the page renders. */
export function histogramStory(model: HistogramModel): string {
  const lines = [model.title];
  if (model.jobId) lines.push(`job ${model.jobId}`);
  if (model.status) lines.push(`status ${model.status}`);
  if (model.message) lines.push(model.message);
  if (model.kind === "counts") {
    for (const row of model.rows) {
      lines.push(`|${row.bitstring}> ${row.count} p ${row.probability.toFixed(4)} bar ${Math.round(row.widthPct)}`);
    }
    if (model.entropy != null) lines.push(`entropy ${model.entropy.toFixed(6)} ${model.entropyLabel}`);
    if (model.engine) lines.push(model.engine);
  }
  return lines.join("\n");
}
