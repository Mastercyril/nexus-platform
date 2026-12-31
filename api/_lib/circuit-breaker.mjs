/**
 * Adaptive circuit breaker and latency tracker for QAI2 v21 upstream engines.
 *
 * Per engine, in memory (kept across warm serverless invocations):
 *   closed --(N consecutive failures/timeouts)--> open
 *   open   --(cooldown elapsed)--> half-open (one probe allowed)
 *   half-open --(probe success)--> closed ; --(probe failure)--> open
 *
 * While open, calls fail immediately (well under 1 ms) instead of waiting on a
 * dead upstream. Latency stats: EWMA, p50, p95 over a sliding window, counts.
 */

export const DEFAULTS = Object.freeze({ failureThreshold: 2, cooldownMs: 30000, window: 50, ewmaAlpha: 0.3, timeoutOpens: true });

/** Primary QAI2: cold-start timeouts must not pin the circuit open. Hard failures still trip it, then recover quickly. */
export const PRIMARY_BREAKER_OPTS = Object.freeze({
  failureThreshold: 2,
  cooldownMs: 8000,
  timeoutOpens: false,
});

const registry = new Map();

export class CircuitOpenError extends Error {
  constructor(engine, retryInMs) {
    super("circuit open for " + engine);
    this.name = "CircuitOpenError";
    this.code = "CIRCUIT_OPEN";
    this.engine = engine;
    this.retry_in_ms = retryInMs;
  }
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

const round = (v) => (v == null ? null : Math.round(v * 100) / 100);

export function createBreaker(name, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const now = opts.now || (() => Date.now());
  const s = {
    state: "closed",
    consecutiveFailures: 0,
    openedAt: 0,
    probeInFlight: false,
    requests: 0,
    successes: 0,
    failures: 0,
    timeouts: 0,
    shortCircuits: 0,
    ewma: null,
    samples: [],
    lastFailureAt: null,
    lastSuccessAt: null,
    lastError: null,
  };

  function refresh() {
    if (s.state === "open" && now() - s.openedAt >= cfg.cooldownMs) {
      s.state = "half-open";
      s.probeInFlight = false;
    }
  }

  function recordLatency(ms) {
    if (!Number.isFinite(ms) || ms < 0) return;
    s.ewma = s.ewma == null ? ms : cfg.ewmaAlpha * ms + (1 - cfg.ewmaAlpha) * s.ewma;
    s.samples.push(ms);
    if (s.samples.length > cfg.window) s.samples.shift();
  }

  function onSuccess(ms) {
    s.successes += 1;
    s.consecutiveFailures = 0;
    s.lastSuccessAt = now();
    s.state = "closed";
    s.probeInFlight = false;
    recordLatency(ms);
  }

  function onFailure(ms, err, timedOut) {
    s.failures += 1;
    if (timedOut) s.timeouts += 1;
    s.lastFailureAt = now();
    s.lastError = timedOut ? "timeout" : "error";
    recordLatency(ms);
    // A scale-to-zero cold start can exceed the primary deadline. Count it, but
    // do not open (or re-open) the circuit: the next request should try QAI2 again.
    const timeoutHoldsClosed = Boolean(timedOut) && cfg.timeoutOpens === false;
    if (timeoutHoldsClosed) {
      if (s.state === "half-open") s.state = "closed";
      s.probeInFlight = false;
      return;
    }
    s.consecutiveFailures += 1;
    if (s.state === "half-open" || s.consecutiveFailures >= cfg.failureThreshold) {
      s.state = "open";
      s.openedAt = now();
    }
    s.probeInFlight = false;
  }

  return {
    name,
    /** True when a call may proceed. In half-open only one probe is admitted. */
    allow() {
      refresh();
      if (s.state === "open") {
        s.shortCircuits += 1;
        return false;
      }
      if (s.state === "half-open") {
        if (s.probeInFlight) {
          s.shortCircuits += 1;
          return false;
        }
        s.probeInFlight = true;
      }
      return true;
    },
    /**
     * Run fn through the breaker. Throws CircuitOpenError immediately when open.
     * Options: timeoutMs marks slow completions as timeouts; isTimeout(err) classifies errors;
     * ignore(err) means the error is not the engine's fault (e.g. caller aborted) and is not counted.
     */
    async exec(fn, { timeoutMs, isTimeout, ignore } = {}) {
      if (!this.allow()) {
        refresh();
        const retry = s.state === "open" ? Math.max(0, cfg.cooldownMs - (now() - s.openedAt)) : 0;
        throw new CircuitOpenError(name, retry);
      }
      s.requests += 1;
      const t0 = now();
      try {
        const out = await fn();
        const ms = now() - t0;
        if (timeoutMs && ms > timeoutMs) onFailure(ms, null, true);
        else onSuccess(ms);
        return out;
      } catch (err) {
        const ms = now() - t0;
        if (ignore && ignore(err)) {
          // Not counted either way; release a half-open probe slot.
          s.probeInFlight = false;
        } else {
          const timedOut = (isTimeout && isTimeout(err)) || err?.name === "TimeoutError" || (timeoutMs ? ms >= timeoutMs : false);
          onFailure(ms, err, Boolean(timedOut));
        }
        throw err;
      }
    },
    recordSuccess(ms = 0) { onSuccess(ms); },
    recordFailure(ms = 0, timedOut = false) { onFailure(ms, null, timedOut); },
    stats() {
      refresh();
      const sorted = [...s.samples].sort((a, b) => a - b);
      return {
        state: s.state,
        requests: s.requests,
        successes: s.successes,
        failures: s.failures,
        timeouts: s.timeouts,
        short_circuits: s.shortCircuits,
        consecutive_failures: s.consecutiveFailures,
        ewma_ms: round(s.ewma),
        p50_ms: round(percentile(sorted, 50)),
        p95_ms: round(percentile(sorted, 95)),
        samples: s.samples.length,
        retry_in_ms: s.state === "open" ? Math.max(0, Math.round(cfg.cooldownMs - (now() - s.openedAt))) : 0,
        last_error: s.lastError,
        cooldown_ms: cfg.cooldownMs,
        timeout_opens: cfg.timeoutOpens !== false,
      };
    },
    reset() {
      Object.assign(s, { state: "closed", consecutiveFailures: 0, openedAt: 0, probeInFlight: false, requests: 0, successes: 0, failures: 0, timeouts: 0, shortCircuits: 0, ewma: null, samples: [], lastFailureAt: null, lastSuccessAt: null, lastError: null });
    },
  };
}

/** Shared breaker per engine name. */
export function getBreaker(name, opts) {
  if (!registry.has(name)) registry.set(name, createBreaker(name, opts));
  return registry.get(name);
}

export function resetBreakers() {
  for (const b of registry.values()) b.reset();
}

/** Telemetry for /api/health: generic engine labels only. */
export function breakerTelemetry() {
  const engines = {};
  for (const [name, b] of registry.entries()) engines[name] = b.stats();
  return { failure_threshold: DEFAULTS.failureThreshold, cooldown_ms: DEFAULTS.cooldownMs, engines };
}
