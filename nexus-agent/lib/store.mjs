import { connectorById } from "./connectors.mjs";
import { httpError } from "./errors.mjs";
import { assertOwns, assertUserId, isUserSecret, scopedKey, secretsMatch, userIdFromKey, USER_PREFIX } from "./isolation.mjs";
import { initialNextRun, isDue, nextRunAfter, parseSchedule } from "./schedule.mjs";

const MAX_AGENTS = 40;
const MAX_TASKS = 80;
const MAX_RUNS = 40;
const MAX_NAME = 80;
const MAX_TEXT = 8000;
const MAX_SECRET = 400;
const MAX_EXTRA = 200;

function emptyState() {
  return { version: 1, secret: "", agents: [], tasks: [], runs: [] };
}

function clip(value, max) {
  const text = String(value ?? "");
  return text.length > max ? text.slice(0, max) : text;
}

function requireName(value) {
  const name = clip(value, MAX_NAME).trim();
  if (!name) throw httpError(400, "Name is required");
  return name;
}

/** @param {unknown} ids */
export function cleanConnectorIds(ids) {
  if (ids == null) return [];
  if (!Array.isArray(ids)) throw httpError(400, "connectors must be a list");
  /** @type {string[]} */
  const out = [];
  for (const id of ids) {
    const key = String(id || "").trim();
    if (!key) continue;
    if (!connectorById(key)) throw httpError(400, "Unknown connector");
    if (!out.includes(key)) out.push(key);
  }
  if (out.length > 12) throw httpError(400, "Too many connectors");
  return out;
}

/** @param {unknown} bag @param {string[]} ids @param {number} max @param {boolean} allowEmpty */
function cleanBag(bag, ids, max, allowEmpty) {
  /** @type {Record<string, string>} */
  const out = {};
  if (bag == null) return out;
  if (typeof bag !== "object" || Array.isArray(bag)) throw httpError(400, "connector details must be an object");
  for (const [id, value] of Object.entries(/** @type {Record<string, unknown>} */ (bag))) {
    if (!ids.includes(id)) continue;
    if (value == null) continue;
    const text = clip(value, max).trim();
    if (!text && !allowEmpty) continue;
    out[id] = text;
  }
  return out;
}

/** @param {string[]} ids @param {Record<string, string>=} extras */
export function connectorPromptLine(ids, extras = {}) {
  return ids
    .map((id) => {
      const name = connectorById(id)?.name || id;
      const extra = String(extras[id] || "");
      if (/^https?:\/\/\S+$/i.test(extra)) return `${name} (${extra})`;
      return name;
    })
    .join(", ");
}

/**
 * Model input. Secrets and non-URL extras are left out on purpose.
 * @param {{ name?: string, instructions?: string, connectorIds?: string[], extras?: Record<string, string> } | null} agent
 * @param {{ name?: string, prompt: string, connectorIds?: string[], extras?: Record<string, string> }} task
 */
export function buildMessages(agent, task) {
  const ids = [...new Set([...(agent?.connectorIds || []), ...(task.connectorIds || [])])];
  const extras = { ...(agent?.extras || {}), ...(task.extras || {}) };
  const lines = [
    "You are Nexus Agent on QAI2 (josephdougherty483/qai2), 13th Chamber LLC.",
    "Complete the task. Use Markdown. Be direct.",
    "Do not invent live data from a connector. You do not receive connector secrets.",
  ];
  if (agent?.name) lines.push(`Agent: ${agent.name}`);
  if (agent?.instructions) lines.push(`Agent instructions:\n${agent.instructions}`);
  if (ids.length) lines.push(`Attached connectors: ${connectorPromptLine(ids, extras)}.`);
  return [
    { role: "system", content: lines.join("\n\n") },
    { role: "user", content: task.prompt },
  ];
}

/** @param {any} agent */
export function viewAgent(agent) {
  const connectorIds = agent.connectorIds || [];
  return {
    id: agent.id,
    name: agent.name,
    instructions: agent.instructions,
    connectorIds,
    connectors: connectorIds.map((id) => ({
      id,
      name: connectorById(id)?.name || id,
      keySet: Boolean(agent.secrets?.[id]),
      extra: agent.extras?.[id] || "",
    })),
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
  };
}

/** @param {any} task */
export function viewTask(task) {
  const connectorIds = task.connectorIds || [];
  return {
    id: task.id,
    agentId: task.agentId,
    name: task.name,
    prompt: task.prompt,
    enabled: task.enabled !== false,
    schedule: task.schedule,
    connectorIds,
    connectors: connectorIds.map((id) => ({
      id,
      name: connectorById(id)?.name || id,
      keySet: Boolean(task.secrets?.[id]),
      extra: task.extras?.[id] || "",
    })),
    nextRunAt: task.nextRunAt,
    lastRunAt: task.lastRunAt,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId */
async function load(storage, userId) {
  assertUserId(userId);
  const key = scopedKey(userId);
  assertOwns(userId, key);
  const raw = await storage.get(key);
  if (!raw) return emptyState();
  try {
    const data = JSON.parse(raw);
    return {
      version: 1,
      secret: typeof data.secret === "string" ? data.secret : "",
      agents: Array.isArray(data.agents) ? data.agents : [],
      tasks: Array.isArray(data.tasks) ? data.tasks : [],
      runs: Array.isArray(data.runs) ? data.runs : [],
    };
  } catch {
    return emptyState();
  }
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {any} state */
async function save(storage, userId, state) {
  const key = scopedKey(userId);
  assertOwns(userId, key);
  await storage.put(key, JSON.stringify(state));
}

/** User APIs must present the secret stored in this private record. */
async function loadOwned(storage, userId, secret) {
  const state = await load(storage, userId);
  if (!isUserSecret(secret) || !secretsMatch(secret, state.secret)) throw httpError(401, "Secret required");
  return state;
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {string} secret */
export async function createDesk(storage, userId, secret) {
  if (!isUserSecret(secret)) throw httpError(401, "Secret required");
  const existing = await load(storage, userId);
  if (existing.secret) throw httpError(409, "Desk already exists");
  const state = emptyState();
  state.secret = secret;
  await save(storage, userId, state);
}

function mergeSecrets(previous, ids, incoming) {
  /** @type {Record<string, string>} */
  const next = {};
  for (const id of ids) {
    if (previous?.[id]) next[id] = previous[id];
  }
  if (incoming == null) return next;
  if (typeof incoming !== "object" || Array.isArray(incoming)) throw httpError(400, "secrets must be an object");
  for (const [id, value] of Object.entries(incoming)) {
    if (!ids.includes(id)) continue;
    if (value == null) continue;
    const text = clip(value, MAX_SECRET).trim();
    if (!text) delete next[id];
    else next[id] = text;
  }
  return next;
}

function mergeExtras(previous, ids, incoming) {
  const next = { ...cleanBag(previous || {}, ids, MAX_EXTRA, false) };
  if (incoming == null) {
    for (const id of Object.keys(next)) if (!ids.includes(id)) delete next[id];
    return next;
  }
  const patch = cleanBag(incoming, ids, MAX_EXTRA, true);
  for (const id of ids) {
    if (!Object.prototype.hasOwnProperty.call(patch, id)) continue;
    if (!patch[id]) delete next[id];
    else next[id] = patch[id];
  }
  for (const id of Object.keys(next)) if (!ids.includes(id)) delete next[id];
  return next;
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {string} secret */
export async function listAgents(storage, userId, secret) {
  const state = await loadOwned(storage, userId, secret);
  return state.agents.map(viewAgent);
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {string} secret @param {any} input @param {Date} now */
export async function createAgent(storage, userId, secret, input, now) {
  const state = await loadOwned(storage, userId, secret);
  if (state.agents.length >= MAX_AGENTS) throw httpError(400, "Agent limit reached");
  const connectorIds = cleanConnectorIds(input.connectorIds);
  const stamp = now.toISOString();
  const agent = {
    id: crypto.randomUUID(),
    name: requireName(input.name),
    instructions: clip(input.instructions, MAX_TEXT).trim(),
    connectorIds,
    secrets: mergeSecrets({}, connectorIds, input.secrets),
    extras: mergeExtras({}, connectorIds, input.extras),
    createdAt: stamp,
    updatedAt: stamp,
  };
  state.agents.unshift(agent);
  await save(storage, userId, state);
  return viewAgent(agent);
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {string} secret @param {any} input @param {Date} now */
export async function updateAgent(storage, userId, secret, input, now) {
  const state = await loadOwned(storage, userId, secret);
  const agent = state.agents.find((item) => item.id === input.id);
  if (!agent) throw httpError(404, "Agent not found");
  if (input.name != null) agent.name = requireName(input.name);
  if (input.instructions != null) agent.instructions = clip(input.instructions, MAX_TEXT).trim();
  if (input.connectorIds != null) agent.connectorIds = cleanConnectorIds(input.connectorIds);
  agent.secrets = mergeSecrets(agent.secrets, agent.connectorIds, input.secrets);
  agent.extras = mergeExtras(agent.extras, agent.connectorIds, input.extras);
  agent.updatedAt = now.toISOString();
  await save(storage, userId, state);
  return viewAgent(agent);
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {string} secret @param {string} id */
export async function deleteAgent(storage, userId, secret, id) {
  const state = await loadOwned(storage, userId, secret);
  const before = state.agents.length;
  state.agents = state.agents.filter((item) => item.id !== id);
  if (state.agents.length === before) throw httpError(404, "Agent not found");
  for (const task of state.tasks) {
    if (task.agentId === id) task.agentId = null;
  }
  await save(storage, userId, state);
  return { ok: true };
}

function scheduleFromInput(input, previous = null) {
  if (!previous) return parseSchedule(input.schedule, input);
  const raw = input.schedule;
  const patch = typeof raw === "string" ? { kind: raw } : raw && typeof raw === "object" ? raw : {};
  const onceAt = Object.prototype.hasOwnProperty.call(patch, "onceAt")
    ? patch.onceAt
    : Object.prototype.hasOwnProperty.call(input, "onceAt")
      ? input.onceAt
      : previous.onceAt;
  return parseSchedule({
    kind: patch.kind || patch.schedule || previous.kind,
    hour: patch.hour ?? input.hour ?? previous.hour,
    minute: patch.minute ?? input.minute ?? previous.minute,
    weekday: patch.weekday ?? input.weekday ?? previous.weekday,
    cron: patch.cron ?? input.cron ?? previous.cron,
    onceAt,
  });
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {string} secret */
export async function listTasks(storage, userId, secret) {
  const state = await loadOwned(storage, userId, secret);
  return state.tasks.map(viewTask);
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {string} secret @param {any} input @param {Date} now */
export async function createTask(storage, userId, secret, input, now) {
  const state = await loadOwned(storage, userId, secret);
  if (state.tasks.length >= MAX_TASKS) throw httpError(400, "Task limit reached");
  const prompt = clip(input.prompt, MAX_TEXT).trim();
  if (!prompt) throw httpError(400, "Prompt is required");
  const agentId = input.agentId ? String(input.agentId) : null;
  if (agentId && !state.agents.some((agent) => agent.id === agentId)) throw httpError(400, "Unknown agent");
  const connectorIds = cleanConnectorIds(input.connectorIds);
  const schedule = scheduleFromInput(input);
  const stamp = now.toISOString();
  const task = {
    id: crypto.randomUUID(),
    agentId,
    name: requireName(input.name || "Task"),
    prompt,
    enabled: input.enabled !== false,
    schedule,
    connectorIds,
    secrets: mergeSecrets({}, connectorIds, input.secrets),
    extras: mergeExtras({}, connectorIds, input.extras),
    nextRunAt: initialNextRun(schedule, now).toISOString(),
    lastRunAt: null,
    runningUntil: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
  state.tasks.unshift(task);
  await save(storage, userId, state);
  return viewTask(task);
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {string} secret @param {any} input @param {Date} now */
export async function updateTask(storage, userId, secret, input, now) {
  const state = await loadOwned(storage, userId, secret);
  const task = state.tasks.find((item) => item.id === input.id);
  if (!task) throw httpError(404, "Task not found");
  if (input.name != null) task.name = requireName(input.name);
  if (input.prompt != null) {
    const prompt = clip(input.prompt, MAX_TEXT).trim();
    if (!prompt) throw httpError(400, "Prompt is required");
    task.prompt = prompt;
  }
  if (Object.prototype.hasOwnProperty.call(input, "agentId")) {
    const agentId = input.agentId ? String(input.agentId) : null;
    if (agentId && !state.agents.some((agent) => agent.id === agentId)) throw httpError(400, "Unknown agent");
    task.agentId = agentId;
  }
  if (input.connectorIds != null) task.connectorIds = cleanConnectorIds(input.connectorIds);
  task.secrets = mergeSecrets(task.secrets, task.connectorIds, input.secrets);
  task.extras = mergeExtras(task.extras, task.connectorIds, input.extras);
  if (input.enabled != null) task.enabled = Boolean(input.enabled);
  const scheduleTouched = input.schedule != null || ["hour", "minute", "weekday", "cron", "onceAt"].some((key) => input[key] != null);
  if (scheduleTouched) {
    task.schedule = scheduleFromInput(input, task.schedule);
    task.nextRunAt = initialNextRun(task.schedule, now).toISOString();
  }
  task.updatedAt = now.toISOString();
  await save(storage, userId, state);
  return viewTask(task);
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {string} secret @param {string} id */
export async function deleteTask(storage, userId, secret, id) {
  const state = await loadOwned(storage, userId, secret);
  const before = state.tasks.length;
  state.tasks = state.tasks.filter((item) => item.id !== id);
  if (state.tasks.length === before) throw httpError(404, "Task not found");
  state.runs = state.runs.filter((run) => run.taskId !== id);
  await save(storage, userId, state);
  return { ok: true };
}

/** @param {import("./storage.mjs").Storage} storage @param {string} userId @param {string} secret @param {string} taskId */
export async function listRuns(storage, userId, secret, taskId) {
  const state = await loadOwned(storage, userId, secret);
  if (!state.tasks.some((task) => task.id === taskId)) throw httpError(404, "Task not found");
  return state.runs.filter((run) => run.taskId === taskId);
}

/**
 * @param {import("./storage.mjs").Storage} storage
 * @param {string} userId
 * @param {string} taskId
 * @param {{ now: () => Date, complete: (messages: {role: string, content: string}[]) => Promise<{text: string, engine: string, model: string}>, force?: boolean }} deps
 */
export async function runTask(storage, userId, taskId, deps) {
  const now = deps.now();
  const read = () => (deps.internal ? load(storage, userId) : loadOwned(storage, userId, deps.secret));
  const first = await read();
  const task = first.tasks.find((item) => item.id === taskId);
  if (!task) throw httpError(404, "Task not found");
  if (!deps.force && task.runningUntil && new Date(task.runningUntil).getTime() > now.getTime()) {
    throw httpError(409, "Task is already running");
  }
  task.runningUntil = new Date(now.getTime() + 300000).toISOString();
  await save(storage, userId, first);

  const agent = task.agentId ? first.agents.find((item) => item.id === task.agentId) || null : null;
  const messages = buildMessages(agent, task);
  let status = "ok";
  let output = "";
  let engine = "qai2";
  let model = "josephdougherty483/qai2";
  try {
    const result = await deps.complete(messages);
    output = clip(result?.text, 20000).trim();
    if (!output) throw new Error("The model returned an empty reply");
    engine = result.engine === "gemini" ? "gemini" : "qai2";
    model = String(result.model || model);
  } catch (err) {
    status = "error";
    output = clip(err instanceof Error ? err.message : "Run failed", 500);
  }

  const finished = deps.now();
  const state = await read();
  const current = state.tasks.find((item) => item.id === taskId);
  if (!current) throw httpError(404, "Task not found");
  const run = {
    id: crypto.randomUUID(),
    taskId,
    startedAt: now.toISOString(),
    finishedAt: finished.toISOString(),
    status,
    output,
    engine,
    model,
  };
  state.runs.unshift(run);
  state.runs = state.runs.slice(0, MAX_RUNS);
  current.lastRunAt = finished.toISOString();
  current.updatedAt = finished.toISOString();
  current.runningUntil = null;
  current.nextRunAt = current.schedule.kind === "once" ? null : nextRunAfter(current.schedule, finished).toISOString();
  await save(storage, userId, state);
  return { run, task: viewTask(current) };
}

/**
 * Run every due task across sessions. The caller must already be the cron.
 * Response counts only — no prompts, secrets, or user ids.
 * @param {import("./storage.mjs").Storage} storage
 * @param {{ now: () => Date, complete: (messages: any) => Promise<any>, budget?: number }} deps
 */
export async function runDue(storage, deps) {
  const now = deps.now();
  const budget = deps.budget ?? 8;
  // Stop starting new tasks once this elapses so a slow model call still finishes
  // inside the function limit. Tasks left over stay due for the next run.
  const stopStartingAt = Date.now() + (deps.startWindowMs ?? 45000);
  const keys = await storage.list(USER_PREFIX);
  let ran = 0;
  let failed = 0;
  let skipped = 0;
  let capped = false;
  for (const key of keys) {
    const userId = userIdFromKey(key);
    if (!userId) continue;
    assertOwns(userId, key);
    const state = await load(storage, userId);
    for (const task of state.tasks) {
      if (ran + failed >= budget || (ran + failed > 0 && Date.now() > stopStartingAt)) {
        capped = true;
        return { ok: true, ran, failed, skipped, capped };
      }
      if (!isDue(task, now)) {
        skipped += 1;
        continue;
      }
      try {
        const result = await runTask(storage, userId, task.id, { ...deps, internal: true });
        if (result.run.status === "ok") ran += 1;
        else failed += 1;
      } catch (err) {
        if (err && err.status === 409) skipped += 1;
        else failed += 1;
      }
    }
  }
  return { ok: true, ran, failed, skipped, capped };
}
