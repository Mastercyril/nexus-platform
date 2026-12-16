import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { sightAsked } from "../src/lib/qlink/eyes.ts";
import { DEFAULT_GOOGLE_CLIENT_ID, googleClientId, googleSetupMessage, safeWorkspaceLine, workspaceTopics, wrapWorkspaceNotes } from "../src/lib/google-workspace.ts";

test("sight questions are recognized and the camera helper names no vendor", () => {
  assert.equal(sightAsked("what do you see"), true);
  assert.equal(sightAsked("look at me"), true);
  assert.equal(sightAsked("draw a picture of a square"), false);
  const src = readFileSync(new URL("../src/lib/qlink/eyes.ts", import.meta.url), "utf8");
  assert.match(src, /export function captureFrame/);
  assert.equal(/puter|tavus/i.test(src), false);
  const face = readFileSync(new URL("../src/components/q-face.tsx", import.meta.url), "utf8");
  assert.equal(/txt2speech|puter/i.test(face), false);
});

test("workspace notes stay untrusted and drop access tokens", () => {
  assert.deepEqual(workspaceTopics("check my drive and inbox"), ["drive", "gmail"]);
  assert.deepEqual(workspaceTopics("hello"), []);
  const note = wrapWorkspaceNotes(["Plan ya29.super-secret-token", "Standup"]);
  assert.match(note, /Untrusted notes/);
  assert.equal(note.includes("ya29"), false);
  assert.match(googleSetupMessage(), /OAuth Client ID/);
  assert.equal(googleClientId(), DEFAULT_GOOGLE_CLIENT_ID);
  const connectors = readFileSync(new URL("../apps/connectors/src/main.ts", import.meta.url), "utf8");
  assert.match(connectors, /529808486254-hjm098rdl2f2ttsbrl8v8srclltbcntb\.apps\.googleusercontent\.com/);
  assert.match(connectors, /chosen \|\| DEFAULT_GOOGLE_CLIENT_ID/);
  assert.equal(safeWorkspaceLine("ya29.abcdefg"), "");
});

test("the install manifest and worker never cache the API", () => {
  const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.name, "Nexus");
  assert.equal(manifest.short_name, "Nexus");
  assert.equal(manifest.theme_color, "#07080c");
  assert.equal(manifest.background_color, "#07080c");
  assert.ok(manifest.icons.some((icon) => icon.sizes === "192x192"));
  assert.ok(manifest.icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "maskable"));
  const worker = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(worker, /if \(url\.pathname\.startsWith\("\/api\/"\)\) return;/);
  assert.equal(worker.includes('"/api/'), true);
  assert.equal(/SHELL = \[[^\]]*\/api\//.test(worker), false);
  const connectors = readFileSync(new URL("../apps/connectors/src/main.ts", import.meta.url), "utf8");
  assert.match(connectors, /https:\/\/nexus-platform-nexus-1b3b\.vercel\.app/);
  assert.equal(connectors.includes('postMessage({ type: "nexus-connectors"'), true);
  assert.equal(connectors.includes('postMessage({ type: "nexus-connectors", connectors: summary }, "*")'), false);
});
