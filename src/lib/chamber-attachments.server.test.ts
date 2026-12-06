import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { chamberChat } from './chamber.server.ts';

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
afterEach(() => { globalThis.fetch = originalFetch; process.env = { ...originalEnv }; });
const image = { name: 'photo.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,aGVsbG8=' };
const pdf = { name: 'scan.pdf', mimeType: 'application/pdf', dataUrl: 'data:application/pdf;base64,JVBERg==' };
const messages = [{ role: 'user' as const, content: 'Analyze these.' }];

test('gateway-only credentials analyze every photo and PDF without leaking into direct Gemini', async () => {
  process.env.AI_GATEWAY_API_KEY = 'test-gateway';
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), 'https://ai-gateway.vercel.sh/v1/chat/completions');
    const body = JSON.parse(String(options?.body));
    const parts = body.messages.at(-1).content;
    assert.equal(parts.length, 4);
    assert.equal(parts[1].image_url.url, image.dataUrl);
    assert.equal(parts[2].image_url.url, image.dataUrl);
    assert.equal(parts[3].file.file_data, pdf.dataUrl);
    return Response.json({ choices: [{ message: { content: 'Analyzed all three.' } }] });
  };
  const result = await chamberChat({ messages, fallback: false, attachments: [image, { ...image, name: 'second.png' }, pdf] });
  assert.ok(result.ok);
  assert.equal(result.engine, 'gemini-vision');
});
test('direct Gemini receives complete inline data for every image and document', async () => {
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.CHAMBER_TOKEN;
  process.env.GEMINI_API_KEY = 'test-direct';
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /generativelanguage/);
    const body = JSON.parse(String(options?.body));
    assert.deepEqual(body.contents.at(-1).parts.slice(1), [
      { inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } },
      { inlineData: { mimeType: 'application/pdf', data: 'JVBERg==' } },
    ]);
    return Response.json({ candidates: [{ content: { parts: [{ text: 'Read.' }] } }] });
  };
  assert.ok((await chamberChat({ messages, fallback: true, attachments: [image, pdf] })).ok);
});
test('unavailable vision never falls through to a text-only model', async () => {
  process.env.AI_GATEWAY_API_KEY = 'test-gateway';
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  const calls: string[] = [];
  globalThis.fetch = async url => { calls.push(String(url)); return Response.json({}, { status: 403 }); };
  const result = await chamberChat({ messages, fallback: true, attachments: [image] });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /Files were not analyzed/);
  assert.deepEqual(calls, ['https://ai-gateway.vercel.sh/v1/chat/completions']);
});
test('text uploads in Astra mode go to Gemini with their complete contents', async () => {
  process.env.GEMINI_API_KEY = 'test-direct';
  process.env.ASTRA_BEARER = 'do-not-send-astra';
  const text = 'x'.repeat(50_000) + 'THE_END';
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /generativelanguage/);
    const body = JSON.parse(String(options?.body));
    assert.ok(body.contents.at(-1).parts[0].text.includes(text));
    assert.equal(new Headers(options?.headers).get('x-goog-api-key'), 'test-direct');
    assert.doesNotMatch(JSON.stringify(options), /do-not-send-astra/);
    return Response.json({ candidates: [{ content: { parts: [{ text: 'Read the whole text.' }] } }] });
  };
  const result = await chamberChat({ messages, lane: 'astra', fallback: false, attachments: [{ name: 'code.py', mimeType: 'text/plain', text }] });
  assert.ok(result.ok);
  assert.equal(result.engine, 'gemini-vision');
  assert.equal(result.lane, 'File / photo analysis');
});
test('Gemini uploads prefer their dedicated key over unrelated gateway/chamber tokens', async () => {
  process.env.GEMINI_API_KEY = 'test-direct';
  process.env.AI_GATEWAY_API_KEY = 'do-not-send-gateway';
  process.env.CHAMBER_TOKEN = 'do-not-send-chamber';
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /generativelanguage/);
    assert.doesNotMatch(String(url), /test-direct/);
    assert.equal(new Headers(options?.headers).get('x-goog-api-key'), 'test-direct');
    return Response.json({ candidates: [{ content: { parts: [{ text: 'Read photo.' }] } }] });
  };
  assert.ok((await chamberChat({ messages, fallback: false, attachments: [image] })).ok);
});
test('provider errors never leak credentials or claim files were read', async () => {
  process.env.GEMINI_API_KEY = 'test-direct';
  globalThis.fetch = async () => Response.json({error: {message: 'test-direct secret provider text'}}, {status: 400});
  const result = await chamberChat({ messages, fallback: true, attachments: [image] });
  assert.equal(result.ok, false);
  assert.doesNotMatch(JSON.stringify(result), /test-direct|secret provider text/);
});
test('invalid attachment rejected before any provider call', async () => {
  globalThis.fetch = async () => { assert.fail('Invalid file must not call a provider'); };
  const result = await chamberChat({ messages, fallback: true, attachments: [{ ...image, dataUrl: 'broken' }] });
  assert.equal(result.ok, false);
});

test('uploads use a current dedicated Gemini model without altering house fallback configuration', async () => {
  process.env.GEMINI_API_KEY = 'test-analysis-key';
  delete process.env.GEMINI_ANALYSIS_MODEL;
  process.env.GEMINI_MODEL = 'old-house-model';
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent');
    assert.equal(new Headers(options?.headers).get('x-goog-api-key'), 'test-analysis-key');
    return Response.json({ candidates: [{ content: { parts: [{ text: 'The photo shows a balloon.' }] } }] });
  };
  const result = await chamberChat({ messages, fallback: false, attachments: [image] });
  assert.ok(result.ok);
  assert.equal(result.model, 'gemini-3.5-flash');
});

test('upload-model override is respected and an unavailable model never claims analysis', async () => {
  process.env.GEMINI_API_KEY = 'test-analysis-key';
  process.env.GEMINI_ANALYSIS_MODEL = 'gemini-3.5-flash';
  let calls = 0;
  globalThis.fetch = async url => {
    calls++;
    assert.match(String(url), /gemini-3.5-flash:generateContent$/);
    return Response.json({ error: { message: 'unavailable' } }, { status: 404 });
  };
  const result = await chamberChat({ messages, fallback: true, attachments: [pdf] });
  assert.equal(result.ok, false);
  assert.equal(calls, 1);
});
