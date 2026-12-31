/**
 * Wake the scale-to-zero QAI2 host without keeping it always warm.
 * Callers must not echo the upstream URL in public responses.
 */

export const QAI2_FALLBACK_BASE = "https://emprrac1--qai-service-ollamamultiserver-serve.us-east.modal.run";

const WARM_TTL_MS = 20000;
let inflight = null;
let lastOkAt = 0;

export function qai2Bases(env = process.env) {
  const bases = [];
  const api = String(env.QAI2_API_URL || env.QAI2_BASE || "").replace(/\/$/, "");
  const ollama = String(env.OLLAMA_HOST || "").replace(/\/$/, "");
  if (api) bases.push(api);
  if (ollama && ollama !== api) bases.push(ollama);
  if (!bases.length) bases.push(QAI2_FALLBACK_BASE);
  return bases;
}

export function qai2RecentlyWarm(now = Date.now()) {
  return lastOkAt > 0 && now - lastOkAt < WARM_TTL_MS;
}

/**
 * Ping /healthz so Modal can start while the visitor is still reading or typing.
 * Concurrent callers share one in-flight probe. Failures stay silent.
 */
export function warmupQai2({ timeoutMs = 40000, fetchImpl = fetch, env = process.env } = {}) {
  if (qai2RecentlyWarm()) return Promise.resolve({ ok: true, cached: true });
  if (inflight) return inflight;
  inflight = (async () => {
    for (const base of qai2Bases(env)) {
      try {
        const res = await fetchImpl(`${base}/healthz`, {
          method: "GET",
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res && res.ok) {
          lastOkAt = Date.now();
          return { ok: true, cached: false };
        }
      } catch {
        /* try the next configured host */
      }
    }
    return { ok: false, cached: false };
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

export function resetWarmupForTest() {
  inflight = null;
  lastOkAt = 0;
}
