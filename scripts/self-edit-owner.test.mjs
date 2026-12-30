import test from "node:test";
import assert from "node:assert/strict";
import chat from "../api/chat.js";
import { currentModule, resetSelfEditForTest } from "../api/_lib/self-edit.mjs";

const KEY = "k".repeat(40);
const patch = { path: "modules/qlang-lib", content: "let ready = 2\nready" };
async function selfEdit(body, headers = {}) {
  const res = {
    statusCode: 200,
    setHeader() {},
    status(n) {
      this.statusCode = n;
      return this;
    },
    json(v) {
      this.value = v;
      return this;
    },
    end() {},
  };
  await chat(
    { method: "POST", query: { op: "self-edit" }, url: "/api/chat?op=self-edit", headers, body },
    res,
  );
  return res;
}

test("only the owner key can apply or roll back a self-edit", async (t) => {
  const saved = process.env.NEXUS_OWNER_KEY;
  t.after(() => {
    if (saved === undefined) delete process.env.NEXUS_OWNER_KEY;
    else process.env.NEXUS_OWNER_KEY = saved;
    resetSelfEditForTest();
  });
  resetSelfEditForTest();
  const before = currentModule(patch.path);

  for (const configured of [undefined, "short", KEY]) {
    if (configured === undefined) delete process.env.NEXUS_OWNER_KEY;
    else process.env.NEXUS_OWNER_KEY = configured;
    for (const headers of [{}, { "x-nexus-owner-key": "short" }, { "x-nexus-owner-key": "wrong" }])
      for (const op of ["apply", "rollback"])
        assert.equal((await selfEdit({ op, ...patch }, headers)).statusCode, 403);
  }
  assert.equal(currentModule(patch.path), before);
  assert.equal((await selfEdit({ op: "propose", ...patch })).value.proposed, true);
  assert.equal(currentModule(patch.path), before);

  const owner = { "x-nexus-owner-key": KEY };
  assert.equal((await selfEdit({ op: "apply", ...patch }, owner)).statusCode, 200);
  assert.equal(currentModule(patch.path), patch.content);
  assert.equal((await selfEdit({ op: "rollback" }, owner)).statusCode, 200);
  assert.equal(currentModule(patch.path), before);
});
