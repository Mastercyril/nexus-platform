import assert from "node:assert/strict";
import test from "node:test";
import { handleApi } from "./handlers.mjs";
import { assertOwns, scopedKey } from "./isolation.mjs";
import { blobStorage, memoryStorage } from "./storage.mjs";

const USER_A = "a".repeat(32);
const USER_B = "b".repeat(32);
const SECRET_A = "ab".repeat(32);
const SECRET_B = "cd".repeat(32);
const NOW = new Date("2026-12-09T10:15:30.000Z");

function auth(id, secret) {
  return `na_uid=${id}; na_sec=${secret}`;
}

async function seed(storage, userId, secret) {
  await storage.put(
    scopedKey(userId),
    JSON.stringify({ version: 1, secret, agents: [], tasks: [], runs: [] }),
  );
}

function call(storage, path, { method = "GET", cookie, body, headers = {}, env, complete } = {}) {
  const reqHeaders = { ...headers };
  if (cookie) reqHeaders.cookie = cookie;
  if (body !== undefined) reqHeaders["content-type"] = "application/json";
  return handleApi(
    new Request(`http://agent.test${path}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    {
      storage,
      env: env || { CRON_SECRET: "cron-secret" },
      now: () => NOW,
      complete:
        complete ||
        (async () => ({ text: "model output", engine: "qai2", model: "josephdougherty483/qai2" })),
    },
  );
}

test("scoped keys reject another session", () => {
  const keyA = scopedKey(USER_A);
  assert.equal(keyA, `nexus-agent/users/${USER_A}/state.json`);
  assert.throws(() => assertOwns(USER_B, keyA), /isolation violation/);
  assert.throws(() => scopedKey("../etc/passwd"), /Invalid session/);
  assert.throws(() => scopedKey(`${USER_A}/../../${USER_B}`), /Invalid session/);
});

test("blob writes stay on that user's private key", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET", headers: init.headers });
    return new Response("{}", { status: 200 });
  };
  const storage = blobStorage("blob-token", fetchImpl);
  await storage.put(scopedKey(USER_A), "{}");
  assert.equal(calls[0].method, "PUT");
  assert.ok(calls[0].url.startsWith("https://vercel.com/api/blob/?pathname="));
  assert.ok(decodeURIComponent(calls[0].url).includes(`nexus-agent/users/${USER_A}/state.json`));
  assert.equal(calls[0].headers.Authorization, "Bearer blob-token");
  assert.equal(calls[0].headers["x-api-version"], "13");
  assert.equal(calls[0].headers["x-vercel-blob-access"], "private");
  assert.equal(String(calls[0].url).includes(USER_B), false);
});

test("one session cannot see or claim another session's agents and tasks", async () => {
  const storage = memoryStorage();
  await seed(storage, USER_A, SECRET_A);
  await seed(storage, USER_B, SECRET_B);
  const missingSecret = await call(storage, "/api/agents", { cookie: `na_uid=${USER_A}` });
  assert.equal(missingSecret.status, 401);
  const wrongSecret = await call(storage, "/api/agents", { cookie: auth(USER_A, SECRET_B) });
  assert.equal(wrongSecret.status, 401);
  const created = await call(storage, "/api/agents", {
    method: "POST",
    cookie: auth(USER_A, SECRET_A),
    body: {
      name: "Desk A",
      instructions: "Only A",
      connectorIds: ["github"],
      secrets: { github: "ghp_SUPERSECRET" },
      userId: USER_B,
    },
  });
  assert.equal(created.status, 403);

  const agentRes = await call(storage, "/api/agents", {
    method: "POST",
    cookie: auth(USER_A, SECRET_A),
    body: {
      name: "Desk A",
      instructions: "Only A",
      connectorIds: ["github", "n8n"],
      secrets: { github: "ghp_SUPERSECRET" },
      extras: { n8n: "https://n8n.example.com", github: "ghp_EXTRASECRET" },
    },
  });
  assert.equal(agentRes.status, 200);
  const agentBody = await agentRes.json();
  assert.equal(JSON.stringify(agentBody).includes("SUPERSECRET"), false);
  assert.equal(JSON.stringify(agentBody).includes(SECRET_A), false);
  assert.equal(agentBody.agent.connectors.find((item) => item.id === "github").extra, "ghp_EXTRASECRET");
  assert.equal(agentBody.agent.connectors.find((item) => item.id === "github").keySet, true);

  const taskRes = await call(storage, "/api/tasks", {
    method: "POST",
    cookie: auth(USER_A, SECRET_A),
    body: {
      name: "Brief",
      prompt: "Say hello",
      agentId: agentBody.agent.id,
      schedule: "once",
      connectorIds: ["slack"],
      secrets: { slack: "xoxb-SECRET" },
    },
  });
  assert.equal(taskRes.status, 200);
  const taskBody = await taskRes.json();
  assert.equal(JSON.stringify(taskBody).includes("xoxb-SECRET"), false);

  const otherAgents = await call(storage, "/api/agents", { cookie: auth(USER_B, SECRET_B) });
  const otherTasks = await call(storage, "/api/tasks", { cookie: auth(USER_B, SECRET_B) });
  assert.deepEqual((await otherAgents.json()).agents, []);
  assert.deepEqual((await otherTasks.json()).tasks, []);

  const stolen = await call(storage, "/api/tasks?op=history&id=" + taskBody.task.id, { cookie: auth(USER_B, SECRET_B) });
  assert.equal(stolen.status, 404);
  const removed = await call(storage, "/api/tasks?op=delete", {
    method: "POST",
    cookie: auth(USER_B, SECRET_B),
    body: { id: taskBody.task.id, userId: USER_A },
  });
  assert.equal(removed.status, 403);

  const anon = await call(storage, "/api/agents", { method: "POST", body: { name: "Nope", userId: USER_A } });
  assert.equal(anon.status, 401);

  let seen = "";
  const ran = await call(storage, "/api/tasks?op=run", {
    method: "POST",
    cookie: auth(USER_A, SECRET_A),
    body: { id: taskBody.task.id },
    complete: async (messages) => {
      seen = JSON.stringify(messages);
      return { text: "desk result for A", engine: "qai2", model: "josephdougherty483/qai2" };
    },
  });
  assert.equal(ran.status, 200);
  assert.equal(seen.includes("SUPERSECRET"), false);
  assert.equal(seen.includes("EXTRASECRET"), false);
  assert.equal(seen.includes("xoxb-SECRET"), false);
  assert.equal(seen.includes("https://n8n.example.com"), true);
  assert.equal(seen.includes("GitHub"), true);

  const historyA = await call(storage, "/api/tasks?op=history&id=" + taskBody.task.id, { cookie: auth(USER_A, SECRET_A) });
  const runsA = (await historyA.json()).runs;
  assert.equal(runsA.length, 1);
  assert.equal(runsA[0].output, "desk result for A");
  assert.equal(runsA[0].taskId, taskBody.task.id);

  const historyB = await call(storage, "/api/tasks?op=history&id=" + taskBody.task.id, { cookie: auth(USER_B, SECRET_B) });
  assert.equal(historyB.status, 404);

  const again = await call(storage, "/api/run-due", {
    method: "POST",
    headers: { authorization: "Bearer cron-secret" },
  });
  const summary = await again.json();
  assert.equal(summary.ran, 0);
  assert.equal(Object.hasOwn(summary, "users"), false);
  assert.equal(JSON.stringify(summary).includes("desk result"), false);
});

test("run-due executes only due tasks and keeps each session's output", async () => {
  const storage = memoryStorage();
  await seed(storage, USER_A, SECRET_A);
  await seed(storage, USER_B, SECRET_B);
  await call(storage, "/api/tasks", {
    method: "POST",
    cookie: auth(USER_A, SECRET_A),
    body: { name: "A once", prompt: "private A", schedule: "once" },
  });
  await call(storage, "/api/tasks", {
    method: "POST",
    cookie: auth(USER_B, SECRET_B),
    body: { name: "B daily", prompt: "private B", schedule: { kind: "daily", hour: 14, minute: 0 } },
  });
  const due = await call(storage, "/api/run-due", {
    method: "GET",
    headers: { authorization: "Bearer cron-secret" },
    complete: async (messages) => ({
      text: messages.at(-1).content,
      engine: "qai2",
      model: "josephdougherty483/qai2",
    }),
  });
  assert.deepEqual(await due.json(), { ok: true, ran: 1, failed: 0, skipped: 1, capped: false });

  const tasksA = await (await call(storage, "/api/tasks", { cookie: auth(USER_A, SECRET_A) })).json();
  const tasksB = await (await call(storage, "/api/tasks", { cookie: auth(USER_B, SECRET_B) })).json();
  assert.equal(tasksA.tasks[0].nextRunAt, null);
  assert.equal(tasksA.tasks[0].lastRunAt, NOW.toISOString());
  assert.equal(tasksB.tasks[0].lastRunAt, null);
  const runsA = await (
    await call(storage, `/api/tasks?op=history&id=${tasksA.tasks[0].id}`, { cookie: auth(USER_A, SECRET_A) })
  ).json();
  assert.equal(runsA.runs[0].output, "private A");
  const runsB = await (
    await call(storage, `/api/tasks?op=history&id=${tasksB.tasks[0].id}`, { cookie: auth(USER_B, SECRET_B) })
  ).json();
  assert.deepEqual(runsB.runs, []);
});

test("running an hourly task schedules the next top of the hour", async () => {
  const storage = memoryStorage();
  await seed(storage, USER_A, SECRET_A);
  const created = await (
    await call(storage, "/api/tasks", {
      method: "POST",
      cookie: auth(USER_A, SECRET_A),
      body: { name: "Hourly", prompt: "ping", schedule: "hourly" },
    })
  ).json();
  assert.equal(created.task.nextRunAt, "2026-12-09T11:00:00.000Z");
  const ran = await (
    await call(storage, "/api/tasks?op=run", {
      method: "POST",
      cookie: auth(USER_A, SECRET_A),
      body: { id: created.task.id },
    })
  ).json();
  assert.equal(ran.task.nextRunAt, "2026-12-09T11:00:00.000Z");
  assert.equal(ran.run.status, "ok");
});

test("cron auth fails closed and a new session cannot pick its id", async () => {
  const storage = memoryStorage();
  const missing = await call(storage, "/api/run-due", { method: "POST", env: {} });
  assert.equal(missing.status, 503);
  const wrong = await call(storage, "/api/run-due", {
    method: "POST",
    headers: { authorization: "Bearer no" },
  });
  assert.equal(wrong.status, 401);
  const claimed = await call(storage, "/api/session", { method: "POST", body: { userId: USER_A } });
  assert.equal(claimed.status, 403);
  const session = await call(storage, "/api/session", { method: "POST", body: {} });
  const body = await session.json();
  assert.match(body.userId, /^[a-f0-9]{32}$/);
  assert.notEqual(body.userId, USER_A);
  const cookies = session.headers.getSetCookie();
  assert.ok(cookies.some((cookie) => cookie.startsWith(`na_uid=${body.userId}`)));
  const secretCookie = cookies.find((cookie) => cookie.startsWith("na_sec="));
  assert.ok(secretCookie);
  const secret = secretCookie.split(";")[0].slice("na_sec=".length);
  assert.match(secret, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(body).includes(secret), false);
  const opened = await call(storage, "/api/agents", { cookie: `na_uid=${body.userId}; na_sec=${secret}` });
  assert.equal(opened.status, 200);
  const bareId = await call(storage, "/api/agents", { cookie: `na_uid=${body.userId}` });
  assert.equal(bareId.status, 401);
  assert.equal(JSON.stringify(body.connectors).includes("Puter"), false);
});
