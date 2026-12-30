/**
 * /api/quantum — IBM Quantum Platform connector for NEXUS / QAI2
 * 13th Chamber LLC · Cyril · Foundation path
 *
 * Ops (POST body.op or ?op=):
 *   token      – exchange API key → short-lived IAM bearer
 *   backends   – list accessible backends
 *   submit     – submit Sampler (or Estimator) job with OpenQASM
 *   status     – job status by id
 *   result     – job result by id
 *   usage      – instance usage (optional)
 *   experiment-start  – build, compile and submit the Nexus hardware experiment
 *   experiment-result – fetch that job and score it
 *   read       – explain an uploaded file; no IBM key, always a clean JSON body
 *
 * Auth (in order of preference):
 *   1. Body: { apiKey, crn }
 *   2. Headers: X-IBM-API-Key, X-IBM-CRN
 *   3. Env: IBM_QUANTUM_API_KEY, IBM_QUANTUM_CRN — only with the owner header X-Nexus-Owner-Key
 *
 * Never logs the raw API key. Bearer tokens are short-lived (~1h).
 */

import { readQuantumFile } from "./_lib/quantum-read.mjs";
import { runQudit } from "./_lib/qudit.mjs";
import {
  bitsFromTags, buildExperiment, chooseQubits, experimentTags, messageBits, scoreExperiment,
} from "./_lib/quantum-experiment.mjs";
import { ADVANCED_TAG, buildAdvanced, chooseAdvanced, scoreAdvanced } from "./_lib/quantum-experiment-advanced.mjs";
import { CAFFEINE_TAG, buildCaffeine, chooseCaffeine, scoreCaffeine } from "./_lib/quantum-experiment-caffeine.mjs";
import { ownerApproved, ownerProblem } from "./_lib/owner.mjs";

const IAM_URL = "https://iam.cloud.ibm.com/identity/token";
const Q_BASE = (process.env.IBM_QUANTUM_BASE || "https://quantum.cloud.ibm.com/api/v1").replace(/\/$/, "");
const LEVELS = {
  standard: { tag: undefined, choose: chooseQubits, build: buildExperiment, score: scoreExperiment },
  advanced: { tag: ADVANCED_TAG, choose: chooseAdvanced, build: buildAdvanced, score: scoreAdvanced },
  caffeine: { tag: CAFFEINE_TAG, choose: chooseCaffeine, build: buildCaffeine, score: scoreCaffeine },
};
const API_VERSION = process.env.IBM_API_VERSION || "2026-04-15";

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-IBM-API-Key,X-IBM-CRN,X-Nexus-Owner-Key,X-Person-Code");
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  cors(res);
  res.end(JSON.stringify(data));
}

function pickCreds(req, body) {
  // The stored key belongs to the owner. Everyone else brings their own.
  const stored = ownerApproved(req) ? process.env : {};
  const apiKey =
    body.apiKey ||
    body.token ||
    req.headers["x-ibm-api-key"] ||
    stored.IBM_QUANTUM_API_KEY ||
    "";
  const crn =
    body.crn ||
    body.instanceCrn ||
    req.headers["x-ibm-crn"] ||
    stored.IBM_QUANTUM_CRN ||
    "";
  return { apiKey: String(apiKey).trim(), crn: String(crn).trim() };
}

async function getBearer(apiKey) {
  if (!apiKey) throw new Error("IBM Quantum API key required");
  const res = await fetch(IAM_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn:ibm:params:oauth:grant-type:apikey&apikey=${encodeURIComponent(apiKey)}`,
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.errorMessage || data.error || `IAM token failed (${res.status})`);
  }
  if (!data.access_token) throw new Error("IAM response missing access_token");
  return {
    access_token: data.access_token,
    expires_in: data.expires_in || 3600,
    token_type: data.token_type || "Bearer",
  };
}

function headers(bearer, crn) {
  const h = {
    Accept: "application/json",
    Authorization: `Bearer ${bearer}`,
    "IBM-API-Version": API_VERSION,
  };
  if (crn) h["Service-CRN"] = crn;
  return h;
}

async function listBackends(bearer, crn) {
  const res = await fetch(`${Q_BASE}/backends`, {
    method: "GET",
    headers: headers(bearer, crn),
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || `backends ${res.status}`);
  }
  // Normalize: some responses are { backends: [...] }, others are arrays
  const list = Array.isArray(data) ? data : data.backends || data.devices || [];
  return {
    ok: true,
    count: list.length,
    backends: list.map((b) => {
      if (typeof b === "string") return { name: b };
      return {
        name: b.name || b.backend_name || b.id,
        status: b.status || b.state || undefined,
        qubits: b.n_qubits || b.num_qubits || b.qubits || undefined,
        simulator: b.simulator ?? /sim/i.test(String(b.name || "")),
      };
    }),
  };
}

async function getJson(path, bearer, crn, label) {
  const res = await fetch(`${Q_BASE}${path}`, { headers: headers(bearer, crn), signal: AbortSignal.timeout(25000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || data.errors?.[0]?.message || `${label} ${res.status}`);
  return data;
}

/** The API key can list its own instances, so the caller does not have to supply a CRN. */
async function resolveCrn(bearer, crn) {
  if (crn) return crn;
  const res = await fetch("https://resource-controller.cloud.ibm.com/v2/resource_instances?type=service_instance&limit=100", {
    headers: { Accept: "application/json", Authorization: `Bearer ${bearer}` },
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  const found = (data.resources || [])
    .filter((r) => r.state === "active")
    .map((r) => String(r.crn || r.id || ""))
    .filter((id) => id.startsWith("crn:v1:bluemix:public:quantum-computing:us-east:"));
  if (found.length === 1) return found[0];
  throw new Error(found.length ? "Several IBM Quantum instances found. Send X-IBM-CRN to choose one." : "Service-CRN (instance CRN) required");
}

async function pickBackend(bearer, crn, wanted) {
  if (wanted) {
    if (!/^[a-z0-9_]{3,40}$/i.test(wanted)) throw new Error("A valid backend name is required");
    return wanted;
  }
  const data = await getJson("/backends", bearer, crn, "backends");
  const list = Array.isArray(data) ? data : data.backends || data.devices || [];
  const usable = list
    .map((b) => (typeof b === "string" ? { name: b } : b))
    .filter((b) => {
      const state = String(b.status?.name || b.status?.status || b.status || b.state || "online");
      return !b.simulator && /^(online|active|available)$/i.test(state);
    })
    .sort((a, b) => (a.queue_length ?? a.pending_jobs ?? 0) - (b.queue_length ?? b.pending_jobs ?? 0));
  const name = usable[0]?.name || usable[0]?.backend_name || usable[0]?.id;
  if (!name) throw new Error("No IBM backend is online for this instance");
  return name;
}

async function startExperiment(bearer, crn, opts) {
  const level = String(opts.level || "standard");
  if (!Object.hasOwn(LEVELS, level)) throw new RangeError("level must be standard, advanced or caffeine");
  const plan = LEVELS[level];
  const bits = messageBits(opts.message);
  const shots = Number(opts.shots ?? 4096);
  if (!Number.isInteger(shots) || shots < 256 || shots > 4096) throw new RangeError("shots must be 256 to 4096");
  const backend = await pickBackend(bearer, crn, opts.backend);
  const base = `/backends/${encodeURIComponent(backend)}`;
  const [configuration, properties] = await Promise.all([
    getJson(`${base}/configuration`, bearer, crn, "configuration"),
    getJson(`${base}/properties`, bearer, crn, "properties").catch(() => null),
  ]);
  const qubits = plan.choose(configuration, properties, bits.length);
  const circuits = plan.build({ bits, ...qubits });
  const job = await postJob(bearer, crn, {
    program_id: "sampler",
    backend,
    tags: experimentTags(bits, plan.tag),
    params: { pubs: circuits.map((c) => [c, null, shots]), options: {}, version: 2, support_qiskit: false },
  });
  return { ok: true, jobId: job.id, level, backend, calibrated: Boolean(properties), shots_per_circuit: shots, circuits: circuits.length, sent_bits: bits, ...qubits };
}

async function experimentResult(bearer, crn, jobId) {
  if (!jobId) throw new Error("jobId required");
  const path = `/jobs/${encodeURIComponent(jobId)}`;
  const job = await getJson(path, bearer, crn, "status");
  const status = String(job.state?.status || job.status || "unknown");
  const bits = bitsFromTags(job.tags);
  if (!bits) throw new Error("This job is not a Nexus experiment");
  if (!/^completed$/i.test(status)) return { ok: true, jobId, backend: job.backend, status, reason: job.state?.reason || undefined };
  const plan = Object.values(LEVELS).find((l) => l.tag && job.tags.includes(l.tag)) || LEVELS.standard;
  const data = await getJson(`${path}/results`, bearer, crn, "result");
  return { ok: true, jobId, backend: job.backend, status, usage: job.usage, ...plan.score(data.results, bits) };
}

async function postJob(bearer, crn, body) {
  const res = await fetch(`${Q_BASE}/jobs`, {
    method: "POST",
    headers: { ...headers(bearer, crn), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || data.errors?.[0]?.message || `submit ${res.status}`);
  if (!data.id) throw new Error("IBM did not return a job id");
  return data;
}

async function submitJob(bearer, crn, opts) {
  const programId = opts.programId || opts.program_id || "sampler";
  const qasm = String(opts.qasm || opts.circuit || "").trim();
  if (!qasm) throw new Error("qasm (OpenQASM 3 string in the backend's native gates) required");
  const backend = await pickBackend(bearer, crn, opts.backend);
  const shots = opts.shots ? Number(opts.shots) : null;
  const pub = programId === "estimator" ? [qasm, opts.observable || "Z", null] : [qasm, null, shots];
  const data = await postJob(bearer, crn, {
    program_id: programId,
    backend,
    params: { pubs: [pub], options: {}, version: 2 },
  });
  return { ok: true, jobId: data.id, backend, programId, raw: { id: data.id, status: data.status || data.state } };
}

async function jobStatus(bearer, crn, jobId) {
  if (!jobId) throw new Error("jobId required");
  const res = await fetch(`${Q_BASE}/jobs/${encodeURIComponent(jobId)}`, {
    method: "GET",
    headers: headers(bearer, crn),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || `status ${res.status}`);
  }
  const status = data.status || data.state?.status || data.state || "unknown";
  return { ok: true, jobId, status, backend: data.backend, raw: data };
}

async function jobResult(bearer, crn, jobId) {
  if (!jobId) throw new Error("jobId required");
  const res = await fetch(`${Q_BASE}/jobs/${encodeURIComponent(jobId)}/results`, {
    method: "GET",
    headers: headers(bearer, crn),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Some deployments put results on the job object itself
    if (res.status === 404) {
      const st = await jobStatus(bearer, crn, jobId);
      return { ok: true, jobId, status: st.status, result: st.raw?.results || st.raw, note: "results endpoint 404; returned job payload" };
    }
    throw new Error(data.message || data.error || `result ${res.status}`);
  }
  return { ok: true, jobId, result: data };
}

async function usage(bearer, crn) {
  const res = await fetch(`${Q_BASE}/usage`, {
    method: "GET",
    headers: headers(bearer, crn),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `usage ${res.status}`);
  return { ok: true, usage: data };
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();

  const url = new URL(req.url || "/", "http://localhost");
  let body = {};
  if (req.method === "POST") {
    body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  }
  const op = (body.op || url.searchParams.get("op") || "backends").toLowerCase();

  try {
    if (op === "qudit") {
      if (req.method !== "POST") return send(res,405,{ok:false,error:"POST required"});
      try {
        return send(res,200,{ok:true,...runQudit(body)});
      } catch (error) {
        return send(res,400,{ok:false,error:error instanceof RangeError ? error.message : "Invalid qudit input"});
      }
    }
    if (op === "read") {
      return send(res, 200, await readQuantumFile(body));
    }

    const { apiKey, crn: givenCrn } = pickCreds(req, body);

    if (op === "token" || op === "auth") {
      const tok = await getBearer(apiKey);
      // Do not return the full token to browsers unless explicitly requested for debugging
      return send(res, 200, {
        ok: true,
        expires_in: tok.expires_in,
        token_type: tok.token_type,
        hint: "Bearer obtained. Send X-IBM-API-Key on each call.",
      });
    }

    if (!apiKey) {
      return send(res, 401, {
        ok: false,
        error: ownerProblem(req) || "IBM Quantum API key required. Send X-IBM-API-Key, or X-Nexus-Owner-Key to use the key stored on the server.",
      });
    }

    const tok = await getBearer(apiKey);
    const bearer = tok.access_token;
    const crn = await resolveCrn(bearer, givenCrn);

    if (op === "experiment-start") {
      if (req.method !== "POST") return send(res, 405, { ok: false, error: "POST required" });
      return send(res, 200, await startExperiment(bearer, crn, body));
    }
    if (op === "experiment-result") {
      return send(res, 200, await experimentResult(bearer, crn, body.jobId || url.searchParams.get("id")));
    }
    if (op === "backends" || op === "list") {
      const out = await listBackends(bearer, crn);
      return send(res, 200, out);
    }
    if (op === "submit" || op === "run") {
      const out = await submitJob(bearer, crn, body);
      return send(res, 200, out);
    }
    if (op === "status") {
      const out = await jobStatus(bearer, crn, body.jobId || body.id || url.searchParams.get("id"));
      return send(res, 200, out);
    }
    if (op === "result" || op === "results") {
      const out = await jobResult(bearer, crn, body.jobId || body.id || url.searchParams.get("id"));
      return send(res, 200, out);
    }
    if (op === "usage") {
      const out = await usage(bearer, crn);
      return send(res, 200, out);
    }

    return send(res, 400, {
      ok: false,
      error: "Unknown op. Use: token | backends | submit | status | result | usage | experiment-start | experiment-result",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const code = e instanceof RangeError || /required|API key|CRN/i.test(msg) ? 400 : /IAM|401|unauthorized/i.test(msg) ? 401 : 502;
    return send(res, code, { ok: false, error: msg });
  }
}
