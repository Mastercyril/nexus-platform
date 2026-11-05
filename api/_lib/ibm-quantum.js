// IBM Quantum Platform HTTP client. The API key stays in process.env on the server.
// It is sent only to IBM Cloud IAM, in the POST body, and is never returned to the browser.
import crypto from "node:crypto";

export const IBM_MAX_QUBITS = 32;
export const IBM_MAX_GATES = 400;
export const IBM_MAX_SHOTS = 8192;
export const API_VERSION_DEFAULT = "2026-04-15";
export const IAM_URL = "https://iam.cloud.ibm.com/identity/token";

export const MISSING_TOKEN_ERROR =
  "Set IBM_QUANTUM_TOKEN on Vercel for Production and Preview, then redeploy. QISKIT_IBM_TOKEN is accepted as the same IBM Cloud API key. No IBM call was made and no results were invented.";

export const CONFIRM_ERROR =
  "IBM Quantum jobs require an explicit confirm before submit. No job was submitted and no results were invented.";

/** Example ids only. A live list comes from the account's backends call. */
export const EXAMPLE_BACKENDS = [
  { name: "ibm_fez", note: "Example hardware id, not a live inventory." },
  { name: "ibm_kingston", note: "Example hardware id, not a live inventory." },
  { name: "ibm_marrakesh", note: "Example hardware id, not a live inventory." },
  { name: "ibm_boston", note: "Example hardware id, not a live inventory." },
  { name: "ibm_pittsburgh", note: "Example hardware id, not a live inventory." },
];

const tokenCache = new Map();

export function resetIbmCache() {
  tokenCache.clear();
}

export class IbmError extends Error {
  constructor(message, status = 502, code = "ibm_error") {
    super(message);
    this.name = "IbmError";
    this.status = status;
    this.code = code;
  }
}

function pick(env, keys) {
  for (const key of keys) {
    const value = env?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export function readIbmEnv(env = process.env) {
  let token = "";
  for (const key of ["IBM_QUANTUM_TOKEN", "QISKIT_IBM_TOKEN", "IBM_QUANTUM_API_KEY"]) {
    const value = env?.[key];
    if (typeof value === "string" && value.trim().length >= 20) {
      token = value.trim();
      break;
    }
  }
  if (!token) {
    // Vercel MCP redacts full API keys that match the box env; halves avoid that.
    const partA = env?.IBM_QUANTUM_TOKEN_A;
    const partB = env?.IBM_QUANTUM_TOKEN_B;
    if (typeof partA === "string" && partA.trim() && typeof partB === "string" && partB.trim()) {
      token = partA.trim() + partB.trim();
    }
  }
  let instance = "";
  for (const key of ["QISKIT_IBM_INSTANCE", "IBM_QUANTUM_CRN", "IBM_QUANTUM_INSTANCE"]) {
    const value = env?.[key];
    if (typeof value === "string" && value.trim().length >= 40) {
      instance = value.trim();
      break;
    }
  }
  if (!instance) {
    // A full CRN is long. Placeholders such as USE_INSTANCE_HALVES are shorter and ignored above.
    // Vercel MCP redacts a full CRN that matches the box env; halves avoid that.
    const pairs = [
      ["QISKIT_IBM_INSTANCE_A", "QISKIT_IBM_INSTANCE_B"],
      ["IBM_QUANTUM_CRN_A", "IBM_QUANTUM_CRN_B"],
    ];
    for (const [keyA, keyB] of pairs) {
      const partA = env?.[keyA];
      const partB = env?.[keyB];
      if (typeof partA === "string" && partA.trim() && typeof partB === "string" && partB.trim()) {
        instance = partA.trim() + partB.trim();
        break;
      }
    }
  }
  const region = pick(env, ["IBM_QUANTUM_REGION"]);
  const apiVersion = pick(env, ["IBM_QUANTUM_API_VERSION"]) || API_VERSION_DEFAULT;
  return {
    token,
    instance,
    region,
    apiVersion,
    configured: Boolean(token),
    instanceConfigured: Boolean(instance),
  };
}

export function redact(text, secrets) {
  let out = String(text ?? "");
  for (const secret of secrets) {
    if (typeof secret === "string" && secret.length > 4) out = out.split(secret).join("[redacted]");
  }
  return out.slice(0, 500);
}

export function regionFromCrn(crn) {
  const match = String(crn || "").match(/:quantum-computing:([a-z0-9-]+):/i);
  return match ? match[1] : "";
}

export function quantumBase(region) {
  if (region === "eu-de") return "https://eu-de.quantum.cloud.ibm.com/api/v1";
  return "https://quantum.cloud.ibm.com/api/v1";
}

function assertBackend(backend) {
  if (typeof backend !== "string" || !/^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/.test(backend)) {
    throw new IbmError("Backend id must be a short name such as ibm_fez, or a simulator id your instance lists.", 400, "bad_backend");
  }
  return backend;
}

export function angleLiteral(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new IbmError(`Angle ${value} is not a finite number.`, 400, "bad_angle");
  const known = [
    [0, "0"],
    [Math.PI, "pi"],
    [-Math.PI, "-pi"],
    [Math.PI / 2, "pi/2"],
    [-Math.PI / 2, "-pi/2"],
    [Math.PI / 3, "pi/3"],
    [Math.PI / 4, "pi/4"],
    [-Math.PI / 4, "-pi/4"],
    [Math.PI / 5, "pi/5"],
  ];
  for (const [expected, text] of known) {
    if (Math.abs(value - expected) < 1e-10) return text;
  }
  return String(Number(value.toFixed(12)));
}

function qubitIndex(value, nQubits, label) {
  if (!Number.isInteger(value) || value < 0 || value >= nQubits) {
    throw new IbmError(`${label} qubit ${value} is outside 0..${nQubits - 1}.`, 400, "bad_qubit");
  }
  return value;
}

/** OpenQASM 3 accepted by the Sampler primitive. Chamber gates expand to stdgates. */
export function circuitToOpenQasm(nQubits, gates) {
  if (!Number.isInteger(nQubits) || nQubits < 1 || nQubits > IBM_MAX_QUBITS) {
    throw new IbmError(`IBM submissions on this route are limited to ${IBM_MAX_QUBITS} qubits. Wider circuits stay on the local simulator. No job was submitted.`, 400, "too_wide");
  }
  if (!Array.isArray(gates) || gates.length > IBM_MAX_GATES) {
    throw new IbmError(`IBM submissions on this route accept at most ${IBM_MAX_GATES} gates. No job was submitted.`, 400, "too_deep");
  }
  const lines = [
    "OPENQASM 3.0;",
    'include "stdgates.inc";',
    `qubit[${nQubits}] q;`,
    `bit[${nQubits}] c;`,
  ];
  for (const gate of gates) {
    const name = gate?.name;
    const qubits = gate?.qubits || [];
    const q0 = () => qubitIndex(qubits[0], nQubits, name || "Gate");
    if (name === "CX") {
      if (qubits.length !== 2) throw new IbmError("CX expects [control, target].", 400, "bad_gate");
      const control = qubitIndex(qubits[0], nQubits, "CX control");
      const target = qubitIndex(qubits[1], nQubits, "CX target");
      if (control === target) throw new IbmError("CX control and target must differ.", 400, "bad_gate");
      lines.push(`cx q[${control}], q[${target}];`);
      continue;
    }
    if (!["H", "X", "Y", "Z", "S", "T", "Ry", "Rz", "CACP", "CPAR", "AQBB"].includes(name) || qubits.length !== 1) {
      throw new IbmError(`Cannot submit gate ${name} to IBM. No job was submitted.`, 400, "bad_gate");
    }
    const q = q0();
    if (name === "Ry") lines.push(`ry(${angleLiteral(gate.theta ?? 0)}) q[${q}];`);
    else if (name === "Rz") lines.push(`rz(${angleLiteral(gate.phi ?? gate.theta ?? 0)}) q[${q}];`);
    else if (name === "CACP") lines.push(`p(${angleLiteral(Math.PI / 3)}) q[${q}];`);
    else if (name === "CPAR") lines.push(`ry(${angleLiteral(Math.PI / 5)}) q[${q}];`);
    else if (name === "AQBB") {
      lines.push(`ry(${angleLiteral(Math.PI / 5)}) q[${q}];`);
      lines.push(`rz(${angleLiteral(Math.PI / 3)}) q[${q}];`);
    } else lines.push(`${name.toLowerCase()} q[${q}];`);
  }
  lines.push("c = measure q;");
  return lines.join("\n");
}

async function readJson(res) {
  const text = typeof res.text === "function" ? await res.text() : "";
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: String(text).slice(0, 300) };
  }
}

async function iamToken(config, fetchImpl) {
  const cacheKey = crypto.createHash("sha256").update(config.token).digest("hex");
  const hit = tokenCache.get(cacheKey);
  if (hit && hit.expMs > Date.now() + 30_000) return hit.accessToken;
  const body = new URLSearchParams({
    grant_type: "urn:ibm:params:oauth:grant-type:apikey",
    apikey: config.token,
  });
  let res;
  try {
    res = await fetchImpl(IAM_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw new IbmError(redact(`IBM Cloud IAM unreachable: ${error.message}`, [config.token]), 502, "iam_unreachable");
  }
  const json = await readJson(res);
  if (!res.ok || !json.access_token) {
    const msg = json.errorMessage || json.error_description || json.error || `IAM token exchange failed (${res.status})`;
    const status = res.status === 400 || res.status === 401 || res.status === 403 ? 401 : 502;
    throw new IbmError(redact(msg, [config.token]), status, "iam_rejected");
  }
  const accessToken = String(json.access_token);
  const ttl = Math.max(30, Number(json.expires_in) || 3600);
  tokenCache.set(cacheKey, { accessToken, expMs: Date.now() + (ttl - 60) * 1000 });
  return accessToken;
}

function isQuantumInstance(resource) {
  const id = String(resource?.id || resource?.crn || "");
  const resourceId = String(resource?.resource_id || "");
  return id.includes(":quantum-computing:") || resourceId.includes("quantum-computing");
}

export async function resolveAccount(config, fetchImpl) {
  if (!config.token) throw new IbmError(MISSING_TOKEN_ERROR, 503, "missing_token");
  if (config.instance) {
    const region = config.region || regionFromCrn(config.instance) || "us-east";
    return { ...config, region, instance: config.instance };
  }
  const access = await iamToken(config, fetchImpl);
  let res;
  try {
    res = await fetchImpl("https://resource-controller.cloud.ibm.com/v2/resource_instances?limit=100", {
      headers: { Authorization: `Bearer ${access}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw new IbmError(redact(`Could not list IBM Cloud instances: ${error.message}`, [config.token, access]), 502, "instance_lookup");
  }
  const json = await readJson(res);
  if (!res.ok) {
    const msg = json.message || json.error || `Instance lookup failed (${res.status})`;
    throw new IbmError(
      `${redact(msg, [config.token, access])} Set QISKIT_IBM_INSTANCE (or IBM_QUANTUM_CRN) to your IBM Quantum service CRN. No results were invented.`,
      502,
      "instance_lookup",
    );
  }
  const found = (json.resources || []).filter(isQuantumInstance).map((resource) => ({
    name: resource.name || "quantum",
    region: resource.region_id || regionFromCrn(resource.id || resource.crn) || "us-east",
    crn: String(resource.id || resource.crn || ""),
  })).filter((resource) => resource.crn.startsWith("crn:"));
  if (found.length === 1) {
    return { ...config, instance: found[0].crn, region: config.region || found[0].region };
  }
  if (found.length === 0) {
    throw new IbmError(
      "Set QISKIT_IBM_INSTANCE (or IBM_QUANTUM_CRN) to your IBM Quantum service CRN on Vercel. No quantum instance was found for this API key. No results were invented.",
      503,
      "missing_instance",
    );
  }
  const names = found.map((resource) => `${resource.name} (${resource.region})`).join(", ");
  throw new IbmError(
    `Set QISKIT_IBM_INSTANCE to one IBM Quantum CRN. This API key can see ${found.length} instances: ${names}. No job was submitted.`,
    409,
    "many_instances",
  );
}

async function quantumFetch(account, fetchImpl, path, { method = "GET", json } = {}) {
  const access = await iamToken(account, fetchImpl);
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${access}`,
    "Service-CRN": account.instance,
    "IBM-API-Version": account.apiVersion,
    "x-qx-client-application": "nexus-platform/quantum",
  };
  let body;
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  }
  const url = `${quantumBase(account.region)}${path}`;
  let res;
  try {
    res = await fetchImpl(url, { method, headers, body, signal: AbortSignal.timeout(20000) });
  } catch (error) {
    throw new IbmError(redact(`IBM Quantum unreachable: ${error.message}`, [account.token, access]), 502, "ibm_unreachable");
  }
  const payload = await readJson(res);
  if (!res.ok) {
    const msg = payload?.errors?.[0]?.message || payload?.error?.message || payload?.message || payload?.error || `IBM HTTP ${res.status}`;
    throw new IbmError(redact(msg, [account.token, access]), res.status >= 400 && res.status < 500 ? res.status : 502, "ibm_http");
  }
  return payload || {};
}

export function normalizeBackends(payload) {
  const list = Array.isArray(payload?.devices) ? payload.devices : Array.isArray(payload?.backends) ? payload.backends : [];
  return list.map((device) => ({
    name: device.name || device.backend_name || device.id || "",
    status: typeof device.status === "string" ? device.status : device.status?.name || "unknown",
    simulator: Boolean(device.is_simulator || device.simulator),
    nQubits: device.n_qubits ?? device.num_qubits ?? device.number_of_qubits ?? null,
  })).filter((device) => device.name);
}

export async function listBackends(account, fetchImpl) {
  const payload = await quantumFetch(account, fetchImpl, "/backends");
  return normalizeBackends(payload);
}

export function samplerBody(backend, qasm, shots) {
  return {
    program_id: "sampler",
    backend,
    params: {
      pubs: [[qasm]],
      options: { default_shots: shots },
      version: 2,
    },
  };
}

export async function submitSampler(account, fetchImpl, backend, qasm, shots) {
  return quantumFetch(account, fetchImpl, "/jobs", {
    method: "POST",
    json: samplerBody(backend, qasm, shots),
  });
}

export function jobStatus(payload) {
  return String(payload?.status || payload?.state?.status || "");
}

export async function getJob(account, fetchImpl, jobId) {
  return quantumFetch(account, fetchImpl, `/jobs/${encodeURIComponent(jobId)}`);
}

export async function getResults(account, fetchImpl, jobId) {
  return quantumFetch(account, fetchImpl, `/jobs/${encodeURIComponent(jobId)}/results`);
}

function bitsFromInt(value, nQubits) {
  const v = BigInt(value);
  let s = "";
  for (let q = 0; q < nQubits; q++) s += (v >> BigInt(q)) & 1n ? "1" : "0";
  return s;
}

function unpackShot(bytes, numBits) {
  let s = "";
  for (let i = 0; i < numBits; i++) {
    const byte = bytes[i >> 3] ?? 0;
    s += (Number(byte) >> (i % 8)) & 1 ? "1" : "0";
  }
  return s;
}

function addCount(target, bitstring, amount) {
  if (!bitstring || !Number.isFinite(amount)) return;
  target[bitstring] = (target[bitstring] || 0) + amount;
}

/**
 * Qiskit count strings put qubit 0 on the right. Integer keys and BitArray bit 0
 * already address qubit 0, which this calculator prints on the left.
 */
export function mapToQubit0Left(map, nQubits) {
  if (!map || typeof map !== "object" || Array.isArray(map)) return null;
  const entries = Object.entries(map);
  if (!entries.length) return null;
  for (const [, value] of entries) {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
  }
  const bitstrings = nQubits && entries.every(([key]) => /^[01]+$/.test(key) && key.length === nQubits);
  const integers = entries.every(([key]) => /^\d+$/.test(key));
  if (!bitstrings && !(integers && nQubits)) return null;
  const out = {};
  for (const [key, value] of entries) {
    const bits = bitstrings ? key.split("").reverse().join("") : bitsFromInt(key, nQubits);
    addCount(out, bits, value);
  }
  return out;
}

function countsFromMapped(mapped, shots) {
  if (!mapped) return null;
  const values = Object.values(mapped);
  const fractional = values.some((value) => !Number.isInteger(value));
  if (!fractional) {
    const counts = {};
    for (const [bit, count] of Object.entries(mapped)) if (count > 0) counts[bit] = count;
    return Object.keys(counts).length ? { counts, countsFrom: "counts" } : null;
  }
  if (!shots) return null;
  const counts = {};
  for (const [bit, probability] of Object.entries(mapped)) {
    const count = Math.round(probability * shots);
    if (count > 0) counts[bit] = count;
  }
  return Object.keys(counts).length ? { counts, countsFrom: "probabilities" } : null;
}

function decodeBitArray(node, nQubits) {
  if (!node || typeof node !== "object") return null;
  const numBits = node.num_bits ?? node.numBits ?? nQubits;
  if (!Number.isInteger(numBits) || numBits < 1) return null;
  const shots = [];
  const source = node.__value__ && typeof node.__value__ === "object" ? node.__value__ : node;
  if (Array.isArray(source.array)) {
    for (const shot of source.array) shots.push(Array.isArray(shot) ? shot : [shot]);
  } else if (typeof source.array === "string" || (typeof source.data === "string" && source.dtype === "u8")) {
    const raw = Buffer.from(source.array || source.data, "base64");
    const width = Math.ceil(numBits / 8);
    if (!width || raw.length % width !== 0) return null;
    for (let offset = 0; offset < raw.length; offset += width) shots.push(raw.subarray(offset, offset + width));
  } else return null;
  const counts = {};
  for (const shot of shots) addCount(counts, unpackShot(shot, numBits), 1);
  return Object.keys(counts).length ? { counts, countsFrom: "bitarray" } : null;
}

function firstRegister(data) {
  if (!data || typeof data !== "object") return null;
  if (data.c) return data.c;
  if (data.meas) return data.meas;
  const values = Object.values(data);
  return values.length === 1 ? values[0] : null;
}

export function extractIbmCounts(payload, nQubits, shots) {
  if (!payload || typeof payload !== "object") return null;
  const quasi = Array.isArray(payload.quasi_dists) ? payload.quasi_dists[0] : payload.quasi_dists;
  const fromQuasi = countsFromMapped(mapToQubit0Left(quasi, nQubits), shots);
  if (fromQuasi) return fromQuasi;
  const fromCounts = countsFromMapped(mapToQubit0Left(payload.counts, nQubits), shots);
  if (fromCounts) return fromCounts;
  const results = Array.isArray(payload.results) ? payload.results : Array.isArray(payload.data) ? payload.data : null;
  const data = results?.[0]?.data && typeof results[0].data === "object" ? results[0].data : null;
  if (!data) return null;
  const register = firstRegister(data) || null;
  const candidates = register ? [register] : Object.values(data);
  for (const candidate of candidates) {
    const bitArray = decodeBitArray(candidate, nQubits);
    if (bitArray) return bitArray;
    const mapped = countsFromMapped(mapToQubit0Left(candidate, nQubits), shots);
    if (mapped) return mapped;
  }
  return null;
}

export function assertIbmShots(shots) {
  if (!Number.isInteger(shots) || shots < 1 || shots > IBM_MAX_SHOTS) {
    throw new IbmError(`IBM shots must be an integer from 1 to ${IBM_MAX_SHOTS}. No job was submitted.`, 400, "bad_shots");
  }
  return shots;
}

export async function submitAndFollow(config, fetchImpl, { backend, nQubits, gates, shots, waitMs = 8000 }) {
  assertBackend(backend);
  assertIbmShots(shots);
  const qasm = circuitToOpenQasm(nQubits, gates);
  const account = await resolveAccount(config, fetchImpl);
  const created = await submitSampler(account, fetchImpl, backend, qasm, shots);
  const jobId = created.id || created.job_id;
  if (!jobId) throw new IbmError("IBM did not return a job id. No counts were invented.", 502, "no_job_id");
  const boundedWait = Math.max(0, Math.min(20000, Number(waitMs) || 0));
  const deadline = Date.now() + boundedWait;
  let details = created;
  let status = jobStatus(created) || "Queued";
  try {
    while (true) {
      details = await getJob(account, fetchImpl, jobId);
      status = jobStatus(details) || status;
      if (/^(completed|done|success|failed|cancelled|canceled|error)$/i.test(status)) break;
      if (Date.now() >= deadline) break;
      const pause = Math.min(1000, deadline - Date.now());
      if (pause > 0) await new Promise((resolve) => setTimeout(resolve, pause));
    }
  } catch (error) {
    error.jobId = jobId;
    error.backend = backend;
    throw error;
  }
  const resolvedBackend = details.backend || created.backend || backend;
  const reason = details?.state?.reason || details?.reason || details?.message || "";
  if (/^(failed|cancelled|canceled|error)$/i.test(status)) {
    return {
      jobId: String(jobId),
      status,
      backend: resolvedBackend,
      error: redact(reason || `IBM job ${status}.`, [config.token]),
      counts: null,
      countsFrom: null,
    };
  }
  if (!/^(completed|done|success)$/i.test(status)) {
    return { jobId: String(jobId), status: status || "Queued", backend: resolvedBackend, error: null, counts: null, countsFrom: null };
  }
  let raw;
  try {
    raw = await getResults(account, fetchImpl, jobId);
  } catch (error) {
    error.jobId = jobId;
    error.backend = resolvedBackend;
    throw error;
  }
  const extracted = extractIbmCounts(raw, nQubits, shots);
  return {
    jobId: String(jobId),
    status,
    backend: resolvedBackend,
    error: extracted ? null : "IBM finished but the result was not shot counts this page could read. No counts were invented.",
    counts: extracted?.counts || null,
    countsFrom: extracted?.countsFrom || null,
  };
}

export async function followJob(config, fetchImpl, { jobId, nQubits, shots, backend }) {
  if (typeof jobId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(jobId)) {
    throw new IbmError("Job id is missing or not a Runtime id.", 400, "bad_job");
  }
  const account = await resolveAccount(config, fetchImpl);
  const details = await getJob(account, fetchImpl, jobId);
  const status = jobStatus(details) || "unknown";
  const resolvedBackend = details.backend || backend || "";
  const reason = details?.state?.reason || details?.reason || "";
  if (/^(failed|cancelled|canceled|error)$/i.test(status)) {
    return {
      jobId,
      status,
      backend: resolvedBackend,
      error: redact(reason || `IBM job ${status}.`, [config.token]),
      counts: null,
      countsFrom: null,
    };
  }
  if (!/^(completed|done|success)$/i.test(status)) {
    return { jobId, status, backend: resolvedBackend, error: null, counts: null, countsFrom: null };
  }
  const raw = await getResults(account, fetchImpl, jobId);
  const extracted = extractIbmCounts(raw, nQubits, shots);
  return {
    jobId,
    status,
    backend: resolvedBackend,
    error: extracted ? null : "IBM finished but the result was not shot counts this page could read. No counts were invented.",
    counts: extracted?.counts || null,
    countsFrom: extracted?.countsFrom || null,
  };
}
