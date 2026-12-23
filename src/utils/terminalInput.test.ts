import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createInputQueue } from './terminalInput.ts';

void test('text typed during a call is sent after it, in order', async () => {
  const sent: string[] = [];
  let finish = () => {};
  const type = createInputQueue((text) => {
    sent.push(text);

    return new Promise<void>((resolve) => {
      finish = resolve;
    });
  });

  const done = type('a');
  void type('b');
  void type('c');
  assert.deepEqual(sent, ['a']);
  finish();
  await new Promise(setImmediate);
  assert.deepEqual(sent, ['a', 'bc']);
  finish();
  await done;
});

void test('a failed call does not block later text', async () => {
  const sent: string[] = [];
  const type = createInputQueue((text) => {
    sent.push(text);

    return Promise.reject(new Error('gone'));
  });

  await type('a');
  await type('b');
  assert.deepEqual(sent, ['a', 'b']);
});
