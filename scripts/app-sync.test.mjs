import test from "node:test";
import assert from "node:assert/strict";
import { handleAppSync } from "../api/_lib/app-sync.mjs";
import { memoryMap } from "../api/_lib/private-store.mjs";

const KEY = "test-sync-key-not-real-32chars!!";

function req(method, { user, since, body, key } = {}) {
  const q = new URLSearchParams();
  if (user) q.set("user", user);
  if (since) q.set("since", since);
  q.set("op", "sync");
  return {
    method,
    url: "/api/memory?" + q.toString(),
    query: Object.fromEntries(q),
    headers: key ? { "x-nexus-key": key } : {},
    body: body || {},
  };
}

test("sync rejects missing or wrong keys", async () => {
  const io = memoryMap();
  const env = { NEXUS_OWNER_KEY: KEY };
  const denied = await handleAppSync(req("GET", { user: "user-lead-joseph" }), io, env);
  assert.equal(denied.status, 401);
  const wrong = await handleAppSync(req("GET", { user: "user-lead-joseph", key: "nope-nope-nope-nope" }), io, env);
  assert.equal(wrong.status, 401);
});

test("sync stores and returns private memories for one user", async () => {
  const io = memoryMap();
  const env = { NEXUS_OWNER_KEY: KEY };
  const push = await handleAppSync(req("POST", {
    key: KEY,
    body: {
      user: "user-lead-joseph",
      memories: [{ client_id: "mem_1", topic: "QSAM", summary: "Prefers QSAM notes", kind: "PREFERENCE" }],
      skills: [{ name: "SCORE", category: "runtime", proficiencyScore: 0.9 }],
    },
  }), io, env);
  assert.equal(push.status, 200);
  assert.equal(push.body.ok, true);
  assert.equal(push.body.user, "user-lead-joseph");
  assert.equal(push.body.pushed.memories[0].client_id, "mem_1");

  const pull = await handleAppSync(req("GET", { user: "user-lead-joseph", key: KEY }), io, env);
  assert.equal(pull.status, 200);
  assert.equal(pull.body.memories.length, 1);
  assert.equal(pull.body.memories[0].topic, "QSAM");
  assert.equal(pull.body.skills[0].name, "SCORE");

  const other = await handleAppSync(req("GET", { user: "user-bio-alice", key: KEY }), io, env);
  assert.equal(other.body.memories.length, 0);
});
