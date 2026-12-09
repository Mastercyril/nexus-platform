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
 *
 * Auth (in order of preference):
 *   1. Body: { apiKey, crn }
 *   2. Headers: X-IBM-API-Key, X-IBM-CRN
 *   3. Env: IBM_QUANTUM_API_KEY, IBM_QUANTUM_CRN
 *
 * Never logs the raw API key. Bearer tokens are short-lived (~1h).
 */

import { ibmRequested, runLocal } from "../src/lib/quantum/codex.js";

const IAM_URL = "https://iam.cloud.ibm.com/identity/token";
const Q_BASE = (process.env.IBM_QUANTUM_BASE || "https://quantum.cloud.ibm.com/api/v1").replace(/\/$/, "");
const API_VERSION = process.env.IBM_API_VERSION || "2026-04-15";

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-IBM-API-Key,X-IBM-CRN,X-Person-Code");
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  cors(res);
  res.end(JSON.stringify(data));
}

function pickCreds(req, body) {
  const apiKey =
    body.apiKey ||
    body.token ||
    req.headers["x-ibm-api-key"] ||
    process.env.IBM_QUANTUM_API_KEY ||
    "";
  const crn =
    body.crn ||
    body.instanceCrn ||
    req.headers["x-ibm-crn"] ||
    process.env.IBM_QUANTUM_CRN ||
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

async function submitJob(bearer, crn, opts) {
  const programId = opts.programId || opts.program_id || "sampler";
  const backend = opts.backend || "ibm_brisbane";
  const qasm = String(opts.qasm || opts.circuit || "").trim();
  if (!qasm) throw new Error("qasm (OpenQASM 2 or 3 string) required");
  if (!crn) throw new Error("Service-CRN (instance CRN) required to submit jobs");

  // Sampler PUB: [circuit, optional params]
  // Estimator PUB: [circuit, observable, optional params]
  let pubs;
  if (programId === "estimator") {
    const observable = opts.observable || "Z";
    pubs = [[qasm, observable, null]];
  } else {
    pubs = [[qasm, null]];
  }

  const body = {
    program_id: programId,
    backend,
    params: { pubs },
  };
  if (opts.shots) body.params.shots = Number(opts.shots);

  const res = await fetch(`${Q_BASE}/jobs`, {
    method: "POST",
    headers: { ...headers(bearer, crn), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || data.errors?.[0]?.message || `submit ${res.status}`);
  }
  return {
    ok: true,
    jobId: data.id || data.job_id,
    backend,
    programId,
    raw: { id: data.id, status: data.status || data.state },
  };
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
    try {
      body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    } catch {
      body = {};
    }
  }
  const op = String(body.op || url.searchParams.get("op") || "local").toLowerCase();

  if (op === "local" || op === "calc" || op === "calculate" || op === "codex") {
    try {
      const input = body.input || body.q || body.text || url.searchParams.get("q") || url.searchParams.get("input") || "QSAM";
      const grav = body.grav ?? body.gravFactor ?? url.searchParams.get("grav") ?? 0;
      const mode = body.mode || url.searchParams.get("mode") || "token";
      return send(res, 200, runLocal({ input, grav, mode }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return send(res, 400, { ok: false, op: "local", ibm: false, calledIbm: false, error: msg });
    }
  }

  if (!ibmRequested(body.ibm ?? url.searchParams.get("ibm"))) {
    return send(res, 200, {
      ok: true,
      ibm: "opt-in",
      called: false,
      calledIbm: false,
      error: "IBM Quantum is opt-in. Pass ibm=1 with your own key. No IBM request was sent.",
      hint: "Local calculator: /api/quantum?op=local&q=QSAM",
    });
  }

  try {
    const { apiKey, crn } = pickCreds(req, body);

    if (op === "token" || op === "auth") {
      const tok = await getBearer(apiKey);
      // Do not return the full token to browsers unless explicitly requested for debugging
      return send(res, 200, {
        ok: true,
        expires_in: tok.expires_in,
        token_type: tok.token_type,
        hint: "Bearer obtained. Pass apiKey on each call or set IBM_QUANTUM_API_KEY on the server.",
      });
    }

    if (!apiKey) {
      return send(res, 200, {
        ok: false,
        ibm: "opt-in",
        called: false,
        calledIbm: false,
        error: "IBM opt-in was set but no API key was sent. Nothing was called.",
      });
    }

    const tok = await getBearer(apiKey);
    const bearer = tok.access_token;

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
      error: "Unknown op. Use: local | token | backends | submit | status | result | usage. IBM ops also need ibm=1.",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const auth = /IAM|401|unauthorized/i.test(msg);
    const code = /required|API key|CRN/i.test(msg) ? 400 : auth ? 200 : 502;
    return send(res, code, { ok: false, ibm: "opt-in", calledIbm: auth, error: auth ? "IBM did not accept the key. No further call was made." : msg });
  }
}
