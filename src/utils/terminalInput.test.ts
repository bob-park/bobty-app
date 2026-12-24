import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createInputQueue, runInput } from './terminalInput.ts';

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

void test('runInput ends the command with one Enter', () => {
  assert.equal(runInput('df -h', false), 'df -h\r');
  assert.equal(runInput('df -h\n', false), 'df -h\r');
  assert.equal(runInput('cd /srv\r\nls\n\n', false), 'cd /srv\rls\r');
});

void test('runInput pastes as one block where the shell knows it', () => {
  assert.equal(runInput('cd /srv\nls\n', true), '\x1b[200~cd /srv\rls\x1b[201~\r');
  assert.equal(runInput('a\x1b[201~b', true), '\x1b[200~ab\x1b[201~\r');
  assert.equal(runInput('a\x1b[20\x1b[201~1~b', true), '\x1b[200~ab\x1b[201~\r');
});
