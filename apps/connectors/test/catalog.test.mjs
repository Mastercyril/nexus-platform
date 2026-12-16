import assert from "node:assert/strict";
import test from "node:test";
import { CONNECTORS } from "../catalog.mjs";

test("catalog lists the accounts Nexus can use and no secrets", () => {
  const ids = CONNECTORS.map((item) => item.id);
  for (const id of ["google-workspace", "github", "gdrive", "gmail", "notion", "vercel", "wordpress", "slack", "x", "mcp"]) {
    assert.ok(ids.includes(id), id);
  }
  assert.equal(JSON.stringify(CONNECTORS).includes("sk-"), false);
});
