import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addEntry, clearBank, loadBank, memoryContextForPrompt } from './memory-bank.ts';

test('learned conversations are recalled even before eight memories exist and can be deleted', () => {
  const values = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  try {
    const bank = addEntry(loadBank(), { title: 'Learned conversation: project', body: 'Prior conversation: the project uses a blue canvas.', kind: 'convo' });
    assert.match(memoryContextForPrompt(bank, 'canvas'), /blue canvas/);
    assert.match(memoryContextForPrompt(loadBank(), 'canvas'), /blue canvas/);
    assert.equal(memoryContextForPrompt(clearBank(bank), 'canvas'), '');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
