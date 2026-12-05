import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createStudioMedia, generateStudioImage, generateStudioVideo } from "./media-lane.server.ts";

const originalEnv = { ...process.env };
afterEach(() => { process.env = { ...originalEnv }; });

test("house and Fable credentials never enable Studio", async () => {
  delete process.env.PUTER_MEDIA_TOKEN;
  process.env.PUTER_API_TOKEN = "test-fable";
  process.env.GEMINI_API_KEY = "test-house";
  process.env.CHAMBER_TOKEN = "test-chamber";
  process.env.AI_GATEWAY_API_KEY = "test-gateway";
  assert.equal((await generateStudioImage("a balloon")).ok, false);
  assert.equal((await generateStudioVideo("a balloon")).ok, false);
});

test("image uses only the dedicated token and image API with neutral metadata", async () => {
  const calls: unknown[] = [];
  const media = createStudioMedia(async token => {
    assert.equal(token, "test-media-token");
    return { ai: {
      txt2img: async (prompt, options) => { calls.push({ prompt, options }); return { src: "https://example.com/picture.png" }; },
      txt2vid: async () => { assert.fail("image requested video"); },
    } };
  }, () => "test-media-token");
  const image = await media.generateStudioImage("  a balloon  ");
  assert.deepEqual(image, { ok: true, url: "https://example.com/picture.png", engine: "studio", model: "image" });
  assert.deepEqual(calls, [{ prompt: "a balloon", options: { model: "gpt-image-2.6-flare" } }]);
});

test("video uses one short clip request and returns playable media", async () => {
  let calls = 0;
  const media = createStudioMedia(async () => ({ ai: {
    txt2img: async () => { assert.fail("video requested image"); },
    txt2vid: async (prompt, options) => {
      calls++;
      assert.equal(prompt, "a moving balloon");
      assert.deepEqual(options, { model: "togetherai:bytedance/seedance-1.0-lite", seconds: 5, size: "864x480" });
      return { src: "https://example.com/clip.mp4" };
    },
  } }), () => "test-media-token");
  const video = await media.generateStudioVideo("a moving balloon");
  assert.ok(video.ok);
  assert.equal(video.model, "video");
  assert.equal(calls, 1);
});

for (const error of [
  { status: 401 }, { status: 402 }, { status: 403 }, { code: "insufficient_funds" },
  { code: "auth_required" }, { code: "token_auth_failed" }, { code: "access_denied" },
  { code: "upstream_timeout" }, { errorCode: "moderation_flagged" }, new TypeError("Failed to fetch"),
]) {
  test(`media errors are contained: ${JSON.stringify(error)}`, async () => {
    let calls = 0;
    const fail = async () => { calls++; throw { ...error, message: "test-media-token private provider details" }; };
    const media = createStudioMedia(async () => ({ ai: { txt2img: fail, txt2vid: fail } }), () => "test-media-token");
    for (const generate of [media.generateStudioImage, media.generateStudioVideo]) {
      const result = await generate("a balloon");
      assert.ok(!result.ok);
      assert.match(result.error, /QAI chat was not called/);
      assert.doesNotMatch(result.error, /test-media-token|provider details|puter/i);
    }
    assert.equal(calls, 2, "no retry or fallback");
  });
}

test("blank prompts never initialize a provider", async () => {
  const media = createStudioMedia(async () => { assert.fail("unexpected initialization"); }, () => "test-media-token");
  assert.equal((await media.generateStudioImage(" ")).ok, false);
  assert.equal((await media.generateStudioVideo(" ")).ok, false);
});

for (const src of ["javascript:alert(1)", "http://example.com/a.png", "https://user:pass@example.com/a.png", "https://example.com/test-media-token"]) {
  test(`unsafe media reference rejected: ${src}`, async () => {
    const generate = async () => ({ src });
    const media = createStudioMedia(async () => ({ ai: { txt2img: generate, txt2vid: generate } }), () => "test-media-token");
    assert.equal((await media.generateStudioImage("a balloon")).ok, false);
  });
}

test("slow video returns an honest timeout without retrying or calling QAI", async () => {
  let calls = 0;
  const slow = async (): Promise<{ src: string }> => { calls++; return new Promise(() => {}); };
  const media = createStudioMedia(async () => ({ ai: { txt2img: slow, txt2vid: slow } }), () => "test-media-token", 5);
  const result = await media.generateStudioVideo("a balloon");
  assert.ok(!result.ok);
  assert.match(result.error, /may still be running/);
  assert.equal(calls, 1);
});
