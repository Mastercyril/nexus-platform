import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

test("api/chat.js does not import raw TypeScript modules", () => {
  const src = readFileSync(join(ROOT, "api/chat.js"), "utf8");
  assert.equal(/\bfrom\s+["'][^"']+\.ts["']/.test(src), false);
  assert.equal(/\bimport\(\s*["'][^"']+\.ts["']\s*\)/.test(src), false);
});

test("plain node can execute api/chat.js qlang and self-edit without TypeScript loaders", () => {
  const script = `
    import handler from ${JSON.stringify(join(ROOT, "api/chat.js"))};
    function mk() {
      const res = { code: 0, body: null, headers: {}, setHeader(k,v){ this.headers[k]=v; }, status(c){ this.code=c; return this; }, json(b){ this.body=b; return this; }, end(){ return this; } };
      return res;
    }
    const q = mk();
    await handler({ method: "POST", query: { op: "qlang" }, url: "/api/chat?op=qlang", headers: {}, body: { source: "let x = 1+2\\nx", action: "eval" } }, q);
    if (q.code !== 200 || q.body?.value !== 3) {
      console.error(JSON.stringify({ qlang: q }));
      process.exit(2);
    }
    for (const action of ["compile", "qasm", "bench"]) {
      const r = mk();
      await handler({ method: "POST", query: { op: "qlang" }, url: "/api/chat?op=qlang", headers: {}, body: { source: "let x = 2\\nx", action } }, r);
      if (r.code !== 200 || r.body?.ok !== true) {
        console.error(JSON.stringify({ action, body: r.body, code: r.code }));
        process.exit(3);
      }
    }
    const s = mk();
    await handler({ method: "POST", query: { op: "self-edit" }, url: "/api/chat?op=self-edit", headers: {}, body: { op: "stats" } }, s);
    if (s.code !== 200 || s.body?.ok !== true) {
      console.error(JSON.stringify({ self: s }));
      process.exit(4);
    }
    const log = mk();
    await handler({ method: "POST", query: { op: "self-edit" }, url: "/api/chat?op=self-edit", headers: {}, body: { op: "log" } }, log);
    if (log.code !== 200 || !Array.isArray(log.body?.audit)) process.exit(5);
    const validate = mk();
    await handler({ method: "POST", query: { op: "self-edit" }, url: "/api/chat?op=self-edit", headers: {}, body: { op: "validate", path: "prompts/chamber", content: "short" } }, validate);
    if (validate.code !== 200 || validate.body?.ok !== false) process.exit(6);
    console.log("ok");
  `;
  const run = spawnSync(process.execPath, ["--no-experimental-strip-types", "--input-type=module", "-e", script], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CODEX_MEMORY_SYNC: "0" },
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout, /ok/);
  assert.doesNotMatch(run.stderr + run.stdout, /Cannot find module|\\.ts['"]/);
});
