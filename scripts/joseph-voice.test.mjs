import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { josephVoice } from "../api/_lib/joseph-voice.mjs";
import { speakableLine, setSpokenVoice, spokenVoice } from "../src/lib/joseph-voice.ts";

test("the public voice clip is the approved sample", () => {
  const bytes = readFileSync(new URL("../public/face/voice/q-ref.wav", import.meta.url));
  const hash = createHash("sha256").update(bytes).digest("hex");
  assert.equal(hash, "c49f0a18ee50e82d37d4488ee2ee345a1f309468a7c98d346a8af2e9a4ea72ff");
  assert.ok(bytes.length > 600_000);
});

test("both speech engines use the same reference and fail over on invalid audio", async t => {
  const clip = readFileSync(new URL("../public/face/voice/q-ref.wav", import.meta.url));
  const uploaded = [];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    const {origin,pathname} = new URL(url);
    if(pathname==="/face/voice/q-ref.wav") return new Response(clip);
    if(pathname.endsWith("/upload")) {
      uploaded.push(Buffer.from(await init.body.get("files").arrayBuffer()));
      return Response.json(["sample.wav"]);
    }
    if(pathname.endsWith("/job"))
      return new Response('event: complete\r\ndata: [{"url":"'+origin+'/sound"}]\r\n\r\n');
    if(pathname==="/sound") return new Response(origin.includes("turbo") ? clip : "not audio".repeat(30));
    return Response.json({event_id:"job"});
  });
  const sound=await josephVoice("Test the selected voice.", "https://example.org");
  assert.deepEqual(uploaded,[clip,clip]);
  assert.deepEqual(sound,clip);
});

test("spoken lines stay within the voice limit and Joseph voice is the default", () => {
  assert.equal(speakableLine("  Hello   Nexus.  "), "Hello Nexus.");
  assert.equal(speakableLine("a".repeat(400)).length, 300);
  assert.equal(spokenVoice(), "joseph");
  setSpokenVoice("fast");
  assert.equal(spokenVoice(), "fast");
  setSpokenVoice("joseph");
});

test("the voice controls do not show third-party names", () => {
  const face = readFileSync(new URL("../src/components/q-face.tsx", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/components/nexus-app.tsx", import.meta.url), "utf8");
  assert.match(app, /Joseph voice/);
  assert.match(app, /Fast voice/);
  assert.equal(/chatterbox|hugging face|resemble|tavus/i.test(face + app), false);
  assert.equal(/puter/i.test(face), false);
});
