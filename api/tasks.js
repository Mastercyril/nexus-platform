/**
 * /api/tasks — Scheduled Grok-bot style agents for NEXUS / QAI2
 * 13th Chamber LLC · Cyril · Foundation path
 *
 * Persist tasks in Vercel Blob (same stack as /api/memory).
 * Vercel Cron hits GET/POST ?op=run once a day (Hobby plan; an hourly
 * cron fails the deploy). This route still accepts hourly, daily,
 * weekly, and monthly tasks. The open app runs due tasks in the browser.
 *
 * Ops:
 *   list     GET/POST  – list tasks (optionally by personCode)
 *   create   POST      – create a task
 *   update   POST      – update a task (id required)
 *   delete   POST      – soft-delete / remove a task
 *   run      GET/POST  – cron entry: run all due tasks (or one id)
 *   history  POST      – recent run log for a task
 *
 * Auth for cron: optional CRON_SECRET header Authorization: Bearer …
 * or query ?secret=
 */

const BLOB_PREFIX = "nexus-tasks";
const MAX_TASKS = 80;
const MAX_HISTORY = 40;

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type,Authorization,X-Person-Code,X-Cron-Secret"
  );
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  cors(res);
  res.end(JSON.stringify(data));
}

function pathTasks() {
  return `${BLOB_PREFIX}/registry.json`;
}
function pathHistory(taskId) {
  return `${BLOB_PREFIX}/history-${taskId}.json`;
}

async function blobPut(pathname, body) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN not configured");
  const headers = {
    Authorization: `Bearer ${token}`,
    "x-api-version": "7",
    "x-content-type": "text/plain",
    "x-add-random-suffix": "0",
    "x-access": "private",
  };
  let res = await fetch(`https://blob.vercel-storage.com/${pathname}`, {
    method: "PUT",
    headers: { ...headers, "x-allow-overwrite": "true" },
    body: typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 400 || res.status === 409) {
    try {
      const list = await fetch(
        `https://blob.vercel-storage.com?prefix=${encodeURIComponent(pathname)}&limit=5`,
        {
          headers: { Authorization: `Bearer ${token}`, "x-api-version": "7" },
          signal: AbortSignal.timeout(12000),
        }
      );
      const data = await list.json();
      for (const b of data?.blobs || []) {
        await fetch(b.url, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}`, "x-api-version": "7" },
        }).catch(() => {});
      }
    } catch {
      /* ignore */
    }
    res = await fetch(`https://blob.vercel-storage.com/${pathname}`, {
      method: "PUT",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  }
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Blob put HTTP ${res.status} ${t.slice(0, 180)}`);
  }
  return res.json().catch(() => ({}));
}

async function blobGet(pathname) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN not configured");
  const list = await fetch(
    `https://blob.vercel-storage.com?prefix=${encodeURIComponent(pathname)}&limit=5`,
    {
      headers: { Authorization: `Bearer ${token}`, "x-api-version": "7" },
      signal: AbortSignal.timeout(15000),
    }
  );
  if (!list.ok) return null;
  const data = await list.json();
  const blobs = data?.blobs || [];
  if (!blobs.length) return null;
  blobs.sort((a, b) =>
    String(b.uploadedAt || "").localeCompare(String(a.uploadedAt || ""))
  );
  const res = await fetch(blobs[0].url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) return null;
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function emptyRegistry() {
  return { version: 1, tasks: [], updatedAt: Date.now() };
}

function normalizeSchedule(s) {
  const v = String(s || "daily").toLowerCase();
  if (["once", "hourly", "daily", "weekly", "monthly", "yearly"].includes(v)) return v;
  return "daily";
}

function isDue(task, now = new Date()) {
  if (!task || task.enabled === false) return false;
  if (task.schedule === "once") {
    return !task.lastRunAt; // run once if never run
  }
  const last = task.lastRunAt ? new Date(task.lastRunAt) : null;
  if (!last) return true;
  const ms = now.getTime() - last.getTime();
  if (task.schedule === "hourly") return ms >= 55 * 60 * 1000; // ~55 min grace
  if (task.schedule === "daily") return ms >= 23 * 60 * 60 * 1000;
  if (task.schedule === "weekly") return ms >= 6.5 * 24 * 60 * 60 * 1000;
  if (task.schedule === "monthly") return ms >= 28 * 24 * 60 * 60 * 1000;
  if (task.schedule === "yearly") return ms >= 360 * 24 * 60 * 60 * 1000;
  return false;
}

function newId() {
  return "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function checkCronAuth(req, body) {
  const secret = process.env.CRON_SECRET || process.env.NEXUS_CRON_SECRET || "";
  if (!secret) return true; // open if not configured (dev)
  const auth = req.headers["authorization"] || "";
  const header = req.headers["x-cron-secret"] || "";
  const q = body?.secret || "";
  if (auth === `Bearer ${secret}`) return true;
  if (header === secret) return true;
  if (q === secret) return true;
  // Vercel Cron sends Authorization: Bearer <CRON_SECRET> when set in project
  return false;
}

async function runOneTask(origin, task) {
  const payload = {
    task: task.task || task.prompt || "",
    personCode: task.personCode || "",
    maxSteps: task.maxSteps || 4,
    search: task.search !== false,
    deadlineMs: task.deadlineMs || 90000,
  };
  // Optional connector hints for future agent expansion
  if (Array.isArray(task.connectors) && task.connectors.length) {
    payload.connectors = task.connectors;
  }
  const res = await fetch(`${origin}/api/agent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(task.personCode ? { "X-Person-Code": String(task.personCode) } : {}),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120000),
  });
  const data = await res.json().catch(() => ({}));
  return {
    ok: Boolean(data.ok),
    status: res.status,
    text: data.text || data.error || "",
    steps: data.steps || [],
    model: data.model,
    elapsedMs: data.elapsedMs,
  };
}

async function appendHistory(taskId, entry) {
  let hist = (await blobGet(pathHistory(taskId))) || { runs: [] };
  hist.runs = [entry, ...(hist.runs || [])].slice(0, MAX_HISTORY);
  hist.updatedAt = Date.now();
  await blobPut(pathHistory(taskId), JSON.stringify(hist));
  return hist;
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();

  const url = new URL(req.url || "/", "http://localhost");
  let body = {};
  if (req.method === "POST") {
    body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  }
  const op = (body.op || url.searchParams.get("op") || "list").toLowerCase();
  const host = req.headers.host || "localhost";
  const origin = `https://${host}`;

  try {
    // --- RUN (cron) ---
    if (op === "run") {
      if (!checkCronAuth(req, body)) {
        return send(res, 401, { ok: false, error: "cron auth failed" });
      }
      const reg = (await blobGet(pathTasks())) || emptyRegistry();
      const now = new Date();
      const onlyId = body.id || url.searchParams.get("id") || "";
      const due = reg.tasks.filter((t) => {
        if (t.deleted) return false;
        if (onlyId && t.id !== onlyId) return false;
        return isDue(t, now);
      });

      const results = [];
      for (const task of due.slice(0, 10)) {
        // hard cap per tick
        try {
          const out = await runOneTask(origin, task);
          task.lastRunAt = now.toISOString();
          task.lastStatus = out.ok ? "ok" : "error";
          task.lastPreview = String(out.text || "").slice(0, 240);
          if (task.schedule === "once") task.enabled = false;
          await appendHistory(task.id, {
            at: task.lastRunAt,
            ok: out.ok,
            preview: task.lastPreview,
            model: out.model,
            elapsedMs: out.elapsedMs,
          });
          results.push({ id: task.id, ok: out.ok, preview: task.lastPreview });
        } catch (e) {
          task.lastRunAt = now.toISOString();
          task.lastStatus = "error";
          task.lastPreview = e instanceof Error ? e.message : String(e);
          results.push({ id: task.id, ok: false, error: task.lastPreview });
        }
      }
      reg.updatedAt = Date.now();
      await blobPut(pathTasks(), JSON.stringify(reg));
      return send(res, 200, {
        ok: true,
        ran: results.length,
        results,
        totalTasks: reg.tasks.filter((t) => !t.deleted).length,
      });
    }

    // --- LIST ---
    if (op === "list") {
      const reg = (await blobGet(pathTasks())) || emptyRegistry();
      const person = body.personCode || url.searchParams.get("personCode") || "";
      let tasks = reg.tasks.filter((t) => !t.deleted);
      if (person) tasks = tasks.filter((t) => t.personCode === person);
      return send(res, 200, {
        ok: true,
        tasks,
        blob: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
      });
    }

    // --- CREATE ---
    if (op === "create") {
      const taskText = String(body.task || body.prompt || "").trim();
      if (!taskText) return send(res, 400, { ok: false, error: "task required" });
      const reg = (await blobGet(pathTasks())) || emptyRegistry();
      const active = reg.tasks.filter((t) => !t.deleted);
      if (active.length >= MAX_TASKS) {
        return send(res, 400, { ok: false, error: `max ${MAX_TASKS} tasks` });
      }
      const task = {
        id: newId(),
        task: taskText.slice(0, 4000),
        schedule: normalizeSchedule(body.schedule),
        connectors: Array.isArray(body.connectors)
          ? body.connectors.map(String).slice(0, 12)
          : String(body.connectors || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 12),
        personCode: String(body.personCode || "").slice(0, 120),
        search: body.search !== false,
        maxSteps: Math.min(8, Math.max(1, Number(body.maxSteps) || 4)),
        deadlineMs: Math.min(120000, Math.max(15000, Number(body.deadlineMs) || 90000)),
        enabled: body.enabled !== false,
        createdAt: new Date().toISOString(),
        lastRunAt: null,
        lastStatus: null,
        lastPreview: null,
        deleted: false,
      };
      reg.tasks.unshift(task);
      reg.updatedAt = Date.now();
      await blobPut(pathTasks(), JSON.stringify(reg));

      // Optional immediate run for schedule=once
      let runResult = null;
      if (task.schedule === "once" && body.runNow !== false) {
        try {
          const out = await runOneTask(origin, task);
          task.lastRunAt = new Date().toISOString();
          task.lastStatus = out.ok ? "ok" : "error";
          task.lastPreview = String(out.text || "").slice(0, 240);
          task.enabled = false;
          await appendHistory(task.id, {
            at: task.lastRunAt,
            ok: out.ok,
            preview: task.lastPreview,
            model: out.model,
            elapsedMs: out.elapsedMs,
          });
          reg.updatedAt = Date.now();
          await blobPut(pathTasks(), JSON.stringify(reg));
          runResult = { ok: out.ok, preview: task.lastPreview };
        } catch (e) {
          runResult = { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      }

      return send(res, 200, { ok: true, task, runResult });
    }

    // --- UPDATE ---
    if (op === "update") {
      const id = body.id;
      if (!id) return send(res, 400, { ok: false, error: "id required" });
      const reg = (await blobGet(pathTasks())) || emptyRegistry();
      const task = reg.tasks.find((t) => t.id === id && !t.deleted);
      if (!task) return send(res, 404, { ok: false, error: "task not found" });
      if (body.task != null) task.task = String(body.task).slice(0, 4000);
      if (body.schedule != null) task.schedule = normalizeSchedule(body.schedule);
      if (body.enabled != null) task.enabled = Boolean(body.enabled);
      if (body.connectors != null) {
        task.connectors = Array.isArray(body.connectors)
          ? body.connectors.map(String).slice(0, 12)
          : String(body.connectors)
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 12);
      }
      if (body.personCode != null) task.personCode = String(body.personCode).slice(0, 120);
      if (body.search != null) task.search = Boolean(body.search);
      reg.updatedAt = Date.now();
      await blobPut(pathTasks(), JSON.stringify(reg));
      return send(res, 200, { ok: true, task });
    }

    // --- DELETE ---
    if (op === "delete") {
      const id = body.id;
      if (!id) return send(res, 400, { ok: false, error: "id required" });
      const reg = (await blobGet(pathTasks())) || emptyRegistry();
      const task = reg.tasks.find((t) => t.id === id);
      if (!task) return send(res, 404, { ok: false, error: "task not found" });
      task.deleted = true;
      task.enabled = false;
      reg.updatedAt = Date.now();
      await blobPut(pathTasks(), JSON.stringify(reg));
      return send(res, 200, { ok: true, deleted: id });
    }

    // --- HISTORY ---
    if (op === "history") {
      const id = body.id || url.searchParams.get("id");
      if (!id) return send(res, 400, { ok: false, error: "id required" });
      const hist = (await blobGet(pathHistory(id))) || { runs: [] };
      return send(res, 200, { ok: true, id, runs: hist.runs || [] });
    }

    return send(res, 400, {
      ok: false,
      error: "Unknown op. Use: list | create | update | delete | run | history",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const code = /BLOB_READ_WRITE_TOKEN/i.test(msg) ? 503 : 500;
    return send(res, code, { ok: false, error: msg });
  }
}
