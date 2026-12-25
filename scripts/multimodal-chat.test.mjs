import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/chat.js";
import health from "../api/health.js";
import { extractMultimodal } from "../api/_lib/multimodal.mjs";

// 1x1 red PNG
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const PDF = "data:application/pdf;base64,JVBERi0xLjQKJUVPRgo=";

function mkRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.send = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
}
async function call(body, headers = {}) {
  const res = mkRes();
  await handler({ method: "POST", headers, query: {}, url: "/api/chat", body }, res);
  return res;
}

const realFetch = globalThis.fetch;
let seen = [];
function mockFetch(fn) {
  seen = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    const payload = opts.body ? JSON.parse(opts.body) : null;
    seen.push({ url: u, payload });
    return fn(u, payload, opts);
  };
}
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
const gemOk = (text) => json({ candidates: [{ content: { parts: [{ text }] } }] });

test.beforeEach(() => {
  process.env.GEMINI_API_KEY = "test-key-not-real";
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.CHAMBER_TOKEN;
});
test.afterEach(() => { globalThis.fetch = realFetch; });

test("health reports multimodal + bundled evolution generations without leaking providers", async () => {
  const res = mkRes();
  await health({}, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.multimodal_supported, true);
  assert.deepEqual(res.body.evolution_generations_bundled, [22, 23, 24]);
  assert.equal(res.body.version, "21.3.0");
  assert.doesNotMatch(JSON.stringify(res.body), /gemini|modal\.run|puter/i);
});

test("image data URL in body.images goes to the vision backup with inline media", async () => {
  mockFetch((u) => u.includes("generativelanguage") ? gemOk("The image is red.") : json({}, 500));
  const res = await call({ prompt: "What color is this?", images: [PNG] });
  assert.equal(res.code, 200);
  assert.equal(res.body.engine, "gemini-multimodal");
  assert.equal(res.body.multimodal, true);
  assert.equal(res.body.fallback_used, false);
  assert.equal(res.body.reply, "The image is red.");
  assert.equal(res.body.attachments_read, 1);
  const g = seen.find((s) => s.url.includes("generativelanguage"));
  const parts = g.payload.contents.at(-1).parts;
  assert.equal(parts[0].text, "What color is this?");
  assert.equal(parts[1].inline_data.mime_type, "image/png");
  assert.ok(!seen.some((s) => s.url.includes("modal.run") || s.url.includes("/api/chat")), "QAI2 must not be asked to see images");
});

test("image-only request (no text) is accepted", async () => {
  mockFetch(() => gemOk("A red pixel."));
  const res = await call({ images: [PNG] });
  assert.equal(res.code, 200);
  assert.equal(res.body.multimodal, true);
  const parts = seen[0].payload.contents.at(-1).parts;
  assert.match(parts[0].text, /Describe/);
});

test("OpenAI-style image_url content array", async () => {
  mockFetch(() => gemOk("ok"));
  const res = await call({ messages: [{ role: "user", content: [{ type: "text", text: "Describe" }, { type: "image_url", image_url: { url: PNG } }] }] });
  assert.equal(res.code, 200);
  assert.equal(res.body.engine, "gemini-multimodal");
  const parts = seen[0].payload.contents.at(-1).parts;
  assert.equal(parts[0].text, "Describe");
  assert.equal(parts[1].inline_data.mime_type, "image/png");
});

test("OpenAI-style file_data PDF and composer attachment shape", async () => {
  mockFetch(() => gemOk("pdf ok"));
  let res = await call({ messages: [{ role: "user", content: [{ type: "file", file: { filename: "a.pdf", file_data: PDF } }] }] });
  assert.equal(res.code, 200);
  assert.equal(seen[0].payload.contents.at(-1).parts.at(-1).inline_data.mime_type, "application/pdf");
  mockFetch(() => gemOk("composer ok"));
  res = await call({ prompt: "read", attachments: [{ name: "shot.png", mimeType: "image/png", dataUrl: PNG }] });
  assert.equal(res.code, 200);
  assert.equal(res.body.reply, "composer ok");
});

test("Gemini inlineData / file_data object shapes", async () => {
  const a = extractMultimodal({ parts: [{ inlineData: { mimeType: "image/webp", data: "AAAA" } }] });
  assert.equal(a.multimodal, true);
  assert.deepEqual(a.media[0], { mime: "image/webp", data: "AAAA" });
  const b = extractMultimodal({ media: [{ inline_data: { mime_type: "video/mp4", data: "BBBB" } }] });
  assert.equal(b.media[0].mime, "video/mp4");
});

test("text attachment from composer is included as text and treated as multimodal", async () => {
  mockFetch(() => gemOk("summary"));
  const res = await call({ prompt: "Summarize", attachments: [{ name: "notes.txt", mimeType: "text/plain", text: "alpha beta" }] });
  assert.equal(res.code, 200);
  assert.equal(res.body.multimodal, true);
  const parts = seen[0].payload.contents.at(-1).parts;
  assert.match(parts[0].text, /alpha beta/);
});

test("history keeps earlier images and text turns", async () => {
  mockFetch(() => gemOk("still red"));
  const res = await call({ messages: [
    { role: "user", content: [{ type: "text", text: "Look" }, { type: "image_url", image_url: { url: PNG } }] },
    { role: "assistant", content: "It is red." },
    { role: "user", content: "Are you sure?" },
  ] });
  assert.equal(res.code, 200);
  const c = seen[0].payload.contents;
  assert.equal(c.length, 3);
  assert.equal(c[0].parts[1].inline_data.mime_type, "image/png");
  assert.equal(c[1].role, "model");
  assert.equal(c[2].parts[0].text, "Are you sure?");
});

test("remote http image URLs are not fetched and are reported as skipped", async () => {
  mockFetch(() => gemOk("no image"));
  const res = await call({ prompt: "what is this", images: ["https://example.com/a.png"] });
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.attachments_skipped, ["remote URL not fetched"]);
  assert.ok(!seen.some((s) => s.url.includes("example.com")));
});

test("unsupported type and too many attachments are rejected with 400", async () => {
  mockFetch(() => gemOk("x"));
  let res = await call({ prompt: "x", images: ["data:application/x-msdownload;base64,AAAA"] });
  assert.equal(res.code, 400);
  res = await call({ prompt: "x", images: Array(7).fill(PNG) });
  assert.equal(res.code, 400);
});

test("vision failure returns 503 and never a blind text answer", async () => {
  mockFetch((u) => u.includes("generativelanguage") ? json({ error: {} }, 500) : json({ message: { content: "blind" } }));
  const res = await call({ prompt: "What color?", images: [PNG] });
  assert.equal(res.code, 503);
  assert.equal(res.body.multimodal, true);
});

test("retired model is skipped: first model 404 then next answers", async () => {
  let n = 0;
  mockFetch(() => (++n === 1 ? json({}, 404) : gemOk("second model")));
  const res = await call({ prompt: "color?", images: [PNG] });
  assert.equal(res.code, 200);
  assert.equal(res.body.reply, "second model");
});

test("plain text chat path is unchanged", async () => {
  mockFetch((u) => u.includes("generativelanguage") ? gemOk("text reply") : json({}, 503));
  const res = await call({ prompt: "hello" });
  assert.equal(res.code, 200);
  assert.equal(res.body.reply, "text reply");
  assert.notEqual(res.body.engine, "gemini-multimodal");
});

test("text-only OpenAI content arrays now parse instead of becoming [object Object]", async () => {
  mockFetch((u) => u.includes("generativelanguage") ? gemOk("text reply") : json({}, 503));
  const res = await call({ messages: [{ role: "user", content: [{ type: "text", text: "hello there" }] }] });
  assert.equal(res.code, 200);
  const sent = JSON.stringify(seen.map((s) => s.payload));
  assert.match(sent, /hello there/);
  assert.doesNotMatch(sent, /\[object Object\]/);
});

test("empty request still 400; invalid JSON 400", async () => {
  let res = await call({});
  assert.equal(res.code, 400);
  res = await call("{bad json");
  assert.equal(res.code, 400);
});

test("Q-Link ops still route (tts/qlink untouched)", async () => {
  const res = mkRes();
  await handler({ method: "GET", headers: {}, query: {}, url: "/api/chat", body: {} }, res);
  assert.equal(res.code, 405);
});
