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
test('large text reaches QAI2 intact, not the old 12,000 character slice', async () => {
  const text = 'x'.repeat(50_000) + 'THE_END';
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(String(options?.body));
    assert.ok(body.messages.at(-1).content.includes(text));
    return Response.json({ message: { content: 'Read the whole text.' } });
  };
  assert.ok((await chamberChat({ messages, fallback: false, attachments: [{ name: 'code.py', mimeType: 'text/plain', text }] })).ok);
});
test('invalid attachment rejected before any provider call', async () => {
  globalThis.fetch = async () => { assert.fail('Invalid file must not call a provider'); };
  const result = await chamberChat({ messages, fallback: true, attachments: [{ ...image, dataUrl: 'broken' }] });
  assert.equal(result.ok, false);
});
