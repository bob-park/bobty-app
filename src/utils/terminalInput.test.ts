import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createInputQueue, endedByUser, macArrowInput, runInput } from './terminalInput.ts';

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

void test('endedByUser: the shell exited right after a key', () => {
  const now = 1_000_000;

  assert.equal(endedByUser(undefined, now - 200, now), true);
  // An account without a shell, or a command that fails at once: the reason must stay readable.
  assert.equal(endedByUser(undefined, undefined, now), false);
  // Logged out for being idle, or a long command ended the shell.
  assert.equal(endedByUser(undefined, now - 60_000, now), false);
  assert.equal(endedByUser('DISCONNECTED', now - 200, now), false);
});

const arrow = (
  key: string,
  mods: { altKey?: boolean; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean } = {},
) => ({
  key,
  altKey: false,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  ...mods,
});

void test('option + arrows move by word', () => {
  assert.equal(macArrowInput(arrow('ArrowLeft', { altKey: true })), '\x1bb');
  assert.equal(macArrowInput(arrow('ArrowRight', { altKey: true })), '\x1bf');
});

void test('command + arrows move to the line ends', () => {
  assert.equal(macArrowInput(arrow('ArrowLeft', { metaKey: true })), '\x01');
  assert.equal(macArrowInput(arrow('ArrowRight', { metaKey: true })), '\x05');
});

void test('other keys and other modifier sets are left to the terminal', () => {
  assert.equal(macArrowInput(arrow('ArrowLeft')), undefined);
  assert.equal(macArrowInput(arrow('ArrowUp', { altKey: true })), undefined);
  assert.equal(macArrowInput(arrow('ArrowLeft', { altKey: true, shiftKey: true })), undefined);
  assert.equal(macArrowInput(arrow('ArrowLeft', { altKey: true, metaKey: true })), undefined);
  assert.equal(macArrowInput(arrow('ArrowRight', { metaKey: true, ctrlKey: true })), undefined);
});
