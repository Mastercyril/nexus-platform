import { zipSync, strToU8 } from "fflate";
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachmentText, prepareAttachment, validateAttachments } from './chat-attachments.ts';

const image = { name: 'photo.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,aGVsbG8=' };
test('all images and complete document text survive validation', () => {
  const text = 'x'.repeat(59_999) + 'Z';
  const input = [image, { ...image, name: 'second.png' }, { name: 'notes.txt', mimeType: 'text/plain', text }];
  assert.deepEqual(validateAttachments(input), input);
  assert.ok(attachmentText(input).includes(text));
});
test('base64 larger than the former truncation threshold stays intact', () => {
  const file = { ...image, dataUrl: 'data:image/png;base64,' + 'a'.repeat(1_800_000) };
  assert.equal(validateAttachments([file])[0].dataUrl, file.dataUrl);
});
test('malformed, unsupported, excessive and oversized attachments fail explicitly', () => {
  for (const value of [null, [null], [{ ...image, dataUrl: 'data:image/png;base64,broken' }],
    [{ ...image, mimeType: 'image/svg+xml' }], Array(7).fill(image),
    [{ name: 'a.txt', mimeType: 'text/plain', text: 'x'.repeat(60_001) }],
    [{ name: 'a.txt', mimeType: 'text/plain', text: 'a\0b' }],
    Array(2).fill({ ...image, dataUrl: 'data:image/png;base64,' + 'a'.repeat(1_800_000) }),
  ]) assert.throws(() => validateAttachments(value));
});
test('text uploads preserve their tail and reject binary and over-limit files', async () => {
  const text = 'x'.repeat(20_001) + 'tail';
  assert.equal((await prepareAttachment(new File([text], 'source.py'))).text, text);
  await assert.rejects(prepareAttachment(new File(['test'], 'report.docx')), /use a text/);
  await assert.rejects(prepareAttachment(new File(['x'.repeat(60_001)], 'notes.txt')), /60,000/);
  await assert.rejects(prepareAttachment(new File([new Uint8Array([255])], 'bad.txt')));
});
test('PDF bytes are represented as PDF rather than decoded as text', async () => {
  const result = await prepareAttachment(new File(['%PDF-1.4 test'], 'scan.pdf', { type: 'application/pdf' }));
  assert.equal(result.mimeType, 'application/pdf');
  assert.equal(result.text, undefined);
  assert.equal(result.dataUrl, 'data:application/pdf;base64,JVBERi0xLjQgdGVzdA==');
});

test('ordinary DEFLATE ZIPs preserve complete text instead of failing or truncating', async () => {
  const text = 'a'.repeat(25_000) + 'IMPORTANT_TAIL';
  const zip = zipSync({ 'source.py': strToU8(text), 'notes.md': strToU8('notes') });
  const result = await prepareAttachment(new File([zip], 'code.zip', { type: 'application/zip' }));
  assert.ok(result.text?.includes(text));
  assert.ok(result.text?.includes('notes'));
});
test('ZIP expansion is bounded and never silently drops the tail', async () => {
  const zip = zipSync({ 'huge.txt': strToU8('a'.repeat(100_000)) });
  await assert.rejects(prepareAttachment(new File([zip], 'huge.zip')), /extracted text exceeds/);
});
test('raw ZIP bytes cannot bypass extraction and reach Gemini as an image', () => {
  assert.throws(() => validateAttachments([{name:'a.zip', mimeType:'application/zip', dataUrl:'data:application/zip;base64,UEs='}]), /unsupported/);
});

test('a photo with no browser MIME type is decoded and normalized', async () => {
  const bitmap = globalThis.createImageBitmap;
  const doc = globalThis.document;
  let closed = false;
  Object.assign(globalThis, {
    createImageBitmap: async () => ({ width: 3200, height: 1600, close() { closed = true; } }),
    document: { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,aGVsbG8=' }) },
  });
  try {
    const result = await prepareAttachment(new File(['photo bytes'], 'PHONE.JPG', { type: '' }));
    assert.equal(result.mimeType, 'image/jpeg');
    assert.equal(result.dataUrl, 'data:image/jpeg;base64,aGVsbG8=');
    assert.equal(closed, true);
  } finally {
    Object.assign(globalThis, { createImageBitmap: bitmap, document: doc });
  }
});
