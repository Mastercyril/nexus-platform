// /api/quantum — local simulator or IBM Quantum Runtime.
// IBM_QUANTUM_TOKEN is read from the server environment only. It is never copied into the response.
import { buildHistogram } from "./histogram.js";
import {
  CONFIRM_ERROR,
  EXAMPLE_BACKENDS,
  IbmError,
  MISSING_TOKEN_ERROR,
  followJob,
  listBackends,
  readIbmEnv,
  resolveAccount,
  submitAndFollow,
} from "./ibm-quantum.js";
import { buildTemplate, executeCircuit, templateCatalog } from "./quantum-engine.js";

export const DISPLAY_SCORE_NOTE =
  "Prototype display scores. escortSuppression, scoreFidelity, scoreDepthReduction, chamberScore, and chshS are constants in the local engine. They are not the kernel.js chat SCORE gate and they are not IBM shot counts.";

function send(res, status, payload) {
  res.status(status).json(payload);
}

function originBlocked(req) {
  const origin = req.headers?.origin;
  if (!origin) return false;
  const host = req.headers?.host;
  if (!host) return false;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

function readBody(req) {
  if (req.body == null || req.body === "") return {};
  if (typeof req.body === "string") return JSON.parse(req.body);
  if (typeof req.body === "object") return req.body;
  throw new SyntaxError("invalid JSON body");
}

export function resolveCircuit(body) {
  if (Array.isArray(body?.gates)) {
    return {
      nQubits: body.nQubits,
      gates: body.gates,
      shots: body.shots,
      template: null,
    };
  }
  if (typeof body?.template === "string" && body.template.trim()) {
    const template = buildTemplate(body.template.trim(), { bits: body.bits, shots: body.shots });
    return {
      nQubits: template.nQubits,
      gates: template.gates,
      shots: body.shots ?? template.shots,
      template,
    };
  }
  const error = new Error("Provide a template id or a gates array and nQubits.");
  error.status = 400;
  error.code = "bad_circuit";
  throw error;
}

function localHistogram(result) {
  return buildHistogram({
    path: "local-simulator",
    counts: result.counts,
    probabilities: result.probabilities,
    entropy: result.vonNeumannEntropy,
    shots: result.shots,
    nQubits: result.nQubits,
    isSparse: result.isSparse,
    activeStates: result.activeStates,
    executionTimeMs: result.executionTimeMs,
    status: "completed",
  });
}

function ibmHistogram(outcome, { nQubits, shots }) {
  return buildHistogram({
    path: "ibm",
    backend: outcome.backend,
    jobId: outcome.jobId,
    status: outcome.status,
    counts: outcome.counts,
    shots,
    nQubits,
    error: outcome.error,
  });
}

function ibmPayload(outcome, circuit) {
  const histogram = ibmHistogram(outcome, circuit);
  return {
    ok: !outcome.error,
    path: "ibm",
    label: histogram.title,
    mode: "ibm",
    backend: outcome.backend || null,
    jobId: outcome.jobId || null,
    status: outcome.status || null,
    countsFrom: outcome.countsFrom || null,
    result: outcome.counts
      ? { nQubits: circuit.nQubits, shots: circuit.shots, counts: outcome.counts }
      : null,
    histogram,
    error: outcome.error || null,
  };
}

export async function handleQuantum(req, res, deps = {}) {
  const env = deps.env || process.env;
  const fetchImpl = deps.fetch || globalThis.fetch;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "OPTIONS") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    res.status(204).end();
    return;
  }
  if (originBlocked(req)) {
    send(res, 403, { ok: false, error: "Cross-origin requests are not accepted." });
    return;
  }
  const config = readIbmEnv(env);
  try {
    if (req.method === "GET") {
      const op = req.query?.op || "config";
      if (op === "config") {
        send(res, 200, {
          ok: true,
          configured: config.configured,
          instanceConfigured: config.instanceConfigured,
          defaultMode: "simulate",
          examples: EXAMPLE_BACKENDS,
          templates: templateCatalog(),
          setup: config.configured ? null : MISSING_TOKEN_ERROR,
          displayScoresNote: DISPLAY_SCORE_NOTE,
          rtc: null,
        });
        return;
      }
      if (op === "backends") {
        if (!config.configured) {
          send(res, 503, { ok: false, error: MISSING_TOKEN_ERROR, code: "missing_token", histogram: buildHistogram({ path: "ibm", error: MISSING_TOKEN_ERROR, status: "error" }), result: null });
          return;
        }
        const account = await resolveAccount(config, fetchImpl);
        const backends = await listBackends(account, fetchImpl);
        send(res, 200, { ok: true, source: "ibm", backends, examples: EXAMPLE_BACKENDS });
        return;
      }
      if (op === "job") {
        if (!config.configured) {
          send(res, 503, { ok: false, error: MISSING_TOKEN_ERROR, code: "missing_token", histogram: buildHistogram({ path: "ibm", error: MISSING_TOKEN_ERROR, status: "error" }), result: null });
          return;
        }
        const nQubits = Number(req.query?.nQubits);
        const shots = Number(req.query?.shots);
        const outcome = await followJob(config, fetchImpl, {
          jobId: req.query?.id,
          nQubits: Number.isInteger(nQubits) ? nQubits : undefined,
          shots: Number.isInteger(shots) ? shots : undefined,
          backend: req.query?.backend,
        });
        const payload = ibmPayload(outcome, {
          nQubits: Number.isInteger(nQubits) ? nQubits : 0,
          shots: Number.isInteger(shots) ? shots : 0,
        });
        send(res, 200, payload);
        return;
      }
      send(res, 400, { ok: false, error: "Unknown op." });
      return;
    }
    if (req.method !== "POST") {
      send(res, 405, { ok: false, error: "Method not allowed." });
      return;
    }
    const body = readBody(req);
    const mode = body.mode == null || body.mode === "" ? "simulate" : body.mode;
    if (mode !== "simulate" && mode !== "ibm") {
      send(res, 400, { ok: false, error: "mode must be simulate or ibm. The default is simulate." });
      return;
    }
    const circuit = resolveCircuit(body);
    if (mode === "simulate") {
      const result = executeCircuit(circuit.nQubits, circuit.gates, circuit.shots);
      const histogram = localHistogram(result);
      send(res, 200, {
        ok: true,
        path: "local-simulator",
        label: histogram.title,
        mode: "simulate",
        template: circuit.template?.id || null,
        templateNote: circuit.template?.note || null,
        result,
        histogram,
        displayScoresNote: DISPLAY_SCORE_NOTE,
        error: null,
      });
      return;
    }
    if (body.confirm !== true) {
      send(res, 400, {
        ok: false,
        path: "ibm",
        error: CONFIRM_ERROR,
        code: "confirm_required",
        histogram: buildHistogram({ path: "ibm", backend: body.backend, error: CONFIRM_ERROR, status: "error" }),
        result: null,
      });
      return;
    }
    if (!config.configured) {
      send(res, 503, {
        ok: false,
        path: "ibm",
        error: MISSING_TOKEN_ERROR,
        code: "missing_token",
        histogram: buildHistogram({ path: "ibm", backend: body.backend, error: MISSING_TOKEN_ERROR, status: "error" }),
        result: null,
      });
      return;
    }
    const outcome = await submitAndFollow(config, fetchImpl, {
      backend: body.backend,
      nQubits: circuit.nQubits,
      gates: circuit.gates,
      shots: circuit.shots,
      waitMs: body.waitMs,
    });
    send(res, 200, { ...ibmPayload(outcome, circuit), template: circuit.template?.id || null });
  } catch (error) {
    if (error instanceof SyntaxError) {
      send(res, 400, { ok: false, error: "Invalid JSON body.", histogram: null, result: null });
      return;
    }
    const status = error.status || (error instanceof IbmError ? 502 : 400);
    const message = String(error.message || "Quantum request failed.");
    const path = error instanceof IbmError || error.jobId ? "ibm" : modeFrom(req);
    send(res, status, {
      ok: false,
      path,
      error: message,
      code: error.code || null,
      jobId: error.jobId || null,
      backend: error.backend || null,
      histogram: buildHistogram({
        path: path === "ibm" ? "ibm" : "local-simulator",
        backend: error.backend,
        jobId: error.jobId,
        error: message,
        status: path === "ibm" ? "error" : null,
      }),
      result: null,
    });
  }
}

function modeFrom(req) {
  const mode = req.body?.mode;
  return mode === "ibm" ? "ibm" : "local-simulator";
}
