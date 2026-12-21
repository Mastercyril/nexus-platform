import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { extractHtml, fallbackShapes, laneLabel, routeBadge, routeHeader, routePrompt, taskIsDue } from "../src/lib/agent-brain.ts";

test("the extension zip is the staged package", () => {
  const bytes = readFileSync(new URL("../public/downloads/nexus-agent-extension.zip", import.meta.url));
  const hash = createHash("sha256").update(bytes).digest("hex");
  assert.equal(hash.startsWith("9b2c4720"), true);
  assert.equal(bytes.length, 42243);
});

test("S-Route matches the hourly agent prompt", () => {
  const prompt = "Schedule an hourly agent task to debug my code";
  const route = routePrompt(prompt);
  assert.ok(route);
  assert.equal(routeBadge(route), "QAI2 V18 S-Route · CODEX 57.8% + XOALPHA 40.3% · R18 0.594");
  const header = routeHeader(route);
  assert.match(header, /^\[QAI2 V18 S-Route\]/);
  assert.equal(/answer in the style of/i.test(header), false);
  assert.equal(route.q_tokens > 0, true);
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
