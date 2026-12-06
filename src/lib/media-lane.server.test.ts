import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { generateStudioImage, generateStudioVideo } from "./media-lane.server.ts";

const env = { ...process.env };
const originalFetch = globalThis.fetch;
afterEach(() => {
  process.env = { ...env };
  globalThis.fetch = originalFetch;
});
function configure() {
  for (const key of [
    "ASTRA_BEARER",
    "ASTRA_TOKEN",
    "ASTRA_MCP_TOKEN",
    "PUTER_ASTRA_TOKEN",
    "PUTER_MEDIA_TOKEN",
  ])
    delete process.env[key];
  process.env.PUTER_API_TOKEN = "test-puter-secret";
  process.env.GEMINI_API_KEY = "must-not-send-analysis-key";
  process.env.CHAMBER_TOKEN = "must-not-send-qai";
  process.env.AI_GATEWAY_API_KEY = "must-not-send-gateway";
}
function mockPuter(
  kind: "image" | "video",
  result = "https://media.example/generated.png",
  error?: object,
) {
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    calls++;
    assert.equal(String(input), "https://api.puter.com/drivers/call");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.auth_token, "test-puter-secret");
    assert.doesNotMatch(JSON.stringify(body), /must-not-send/);
    assert.equal(
      body.interface,
      kind === "video" ? "puter-video-generation" : "puter-image-generation",
    );
    assert.equal(body.args.prompt, "a red balloon");
    assert.equal(
      body.args.model,
      kind === "video" ? "gemini-omni-1.2-flash" : "gemini-3.1-flash-image",
    );
    assert.equal(body.args.test_mode, undefined);
    if (kind === "video") {
      assert.equal(body.args.size, "360p");
      for (const option of ["seconds", "duration", "fps", "generate_audio", "quality"])
        assert.equal(body.args[option], undefined);
    } else assert.equal(body.args.quality, "512");
    if (error) return Response.json(error, { status: 400 });
    return Response.json({ success: true, result });
  };
  return () => calls;
}
for (const kind of ["image", "video"] as const) {
  test(`Gemini ${kind} uses Puter only, without Astra or house credentials`, async () => {
    configure();
    const url = `https://media.example/generated.${kind === "video" ? "mp4" : "png"}`;
    const calls = mockPuter(kind, url);
    const result = await (kind === "video" ? generateStudioVideo : generateStudioImage)(
      "a red balloon",
    );
    assert.deepEqual(result, {
      ok: true,
      url,
      model: kind === "video" ? "gemini-omni-1.2-flash" : "gemini-3.1-flash-image",
      engine: "gemini-puter",
    });
    assert.equal(calls(), 1);
  });
}
test("missing Puter token does not use Gemini analysis or Gateway credentials", async () => {
  configure();
  delete process.env.PUTER_API_TOKEN;
  globalThis.fetch = async () => {
    assert.fail("unexpected service call");
  };
  const result = await generateStudioImage("a red balloon");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /PUTER_API_TOKEN/);
});
test("empty and overlong prompts do not spend credits", async () => {
  configure();
  globalThis.fetch = async () => {
    assert.fail("unexpected service call");
  };
  assert.equal((await generateStudioImage(" ")).ok, false);
  assert.equal((await generateStudioVideo("x".repeat(801))).ok, false);
});
for (const url of [
  "javascript:alert(1)",
  "file:///tmp/media.png",
  "https://user:password@media.example/x",
  "https://media.example/test-puter-secret",
  "data:video/mp4;base64," + "A".repeat(4_000_000),
]) {
  test(`unsafe, secret-bearing or oversized result is rejected (${url.slice(0, 16)})`, async () => {
    configure();
    mockPuter("image", url);
    const result = await generateStudioImage("a red balloon");
    assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /test-puter-secret|password|alert/);
  });
}
test("Gemini error is contained and never retries or leaks provider text", async () => {
  configure();
  const calls = mockPuter("image", "", {
    success: false,
    error: { code: "insufficient_funds", message: "test-puter-secret private upstream text" },
  });
  const result = await generateStudioImage("a red balloon");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /credits/);
  assert.doesNotMatch(JSON.stringify(result), /test-puter-secret|private upstream text/);
  assert.equal(calls(), 1);
});
