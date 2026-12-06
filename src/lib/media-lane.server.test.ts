import assert from "node:assert/strict";
import test from "node:test";
import { generateStudioImage, generateStudioVideo } from "./media-lane.server.ts";

test("studio never calls the network and never mentions paid failures", async () => {
  let called = 0;
  globalThis.fetch = async () => {
    called += 1;
    return new Response("nope", { status: 402 });
  };
  process.env.AI_GATEWAY_API_KEY = "gateway-secret";
  process.env.XAI_API_KEY = "must-not-send";
  const image = await generateStudioImage("a balloon over the chamber");
  const video = await generateStudioVideo("a balloon drifting");
  assert.equal(called, 0);
  assert.equal(image.ok, true);
  assert.equal(video.ok, true);
  if (image.ok && video.ok) {
    assert.match(image.url, /^data:image\/svg\+xml/);
    assert.equal(image.engine, "local-free");
    assert.equal(video.model, "local-free");
    assert.doesNotMatch(`${image.url} ${video.url}`, /401|402|failed to fetch|gateway-secret|must-not-send/i);
  }
});

test("blank prompts do not invent a picture", async () => {
  const image = await generateStudioImage(" ");
  const video = await generateStudioVideo(" ");
  assert.equal(image.ok, false);
  assert.equal(video.ok, false);
  if (!image.ok) assert.match(image.error, /Chat was not called/);
});
