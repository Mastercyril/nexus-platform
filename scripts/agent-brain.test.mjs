import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { extractHtml, fallbackShapes, laneLabel, taskIsDue } from "../src/lib/agent-brain.ts";

test("the extension zip is the staged package", () => {
  const bytes = readFileSync(new URL("../public/downloads/nexus-agent-extension.zip", import.meta.url));
  const hash = createHash("sha256").update(bytes).digest("hex");
  assert.equal(hash.startsWith("7265d3a4aa92e5835d75"), true);
  assert.ok(bytes.length > 30000 && bytes.length < 40000);
});

test("website replies become one complete document", () => {
  const html = extractHtml("Here you go\n```html\n<!DOCTYPE html><html><body><h1>Hi</h1></body></html>\n```");
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /<\/html>/);
  const open = extractHtml("<!DOCTYPE html><html><body><p>cut");
  assert.match(open, /<\/html>/);
});

test("draw fallback lays out labeled steps and lanes stay branded", () => {
  const shapes = fallbackShapes("steps: Plan, Build, Ship", "", 900, 400);
  assert.ok(shapes.some((shape) => shape.t === "rect" && shape.label === "Plan"));
  assert.equal(laneLabel("gemini-fallback", "fast"), "QAI2 V18 cloud");
  assert.equal(laneLabel("qai2-v21", "deep"), "QAI2 V18 deep");
  const due = taskIsDue({ every: 15, created: Date.now() - 16 * 60_000, runs: [] });
  const fresh = taskIsDue({ every: 15, created: Date.now(), runs: [] });
  assert.equal(due, true);
  assert.equal(fresh, false);
});
