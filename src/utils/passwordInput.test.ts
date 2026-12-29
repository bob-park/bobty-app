import assert from 'node:assert/strict';
import { test } from 'node:test';

import { passwordToSave, secretInput } from './passwordInput.ts';

test('an empty field of a server without a password changes nothing', () => {
  // The password may only be missing here, and sync brings it back.
  assert.deepEqual(passwordToSave(false, { action: 'set', value: '' }), { action: 'keep' });
});

test('emptying or removing a saved password clears it', () => {
  assert.deepEqual(passwordToSave(true, { action: 'set', value: '' }), { action: 'clear' });
  assert.deepEqual(passwordToSave(true, { action: 'clear' }), { action: 'clear' });
});

test('a typed or untouched password goes as it is', () => {
  assert.deepEqual(passwordToSave(false, { action: 'set', value: 'pw' }), { action: 'set', value: 'pw' });
  assert.deepEqual(passwordToSave(true, { action: 'keep' }), { action: 'keep' });
});

test('typing into a stored secret keeps, sets or empties it', () => {
  assert.deepEqual(secretInput('pw', 'pw'), { action: 'keep' });
  assert.deepEqual(secretInput('pw', 'x'), { action: 'set', value: 'x' });
  assert.deepEqual(secretInput('pw', ''), { action: 'set', value: '' });
  assert.deepEqual(passwordToSave(true, secretInput('pw', '')), { action: 'clear' });
  assert.deepEqual(secretInput(undefined, 'x'), { action: 'set', value: 'x' });
});

test('a copy takes an untouched password from its source', () => {
  assert.deepEqual(passwordToSave(true, { action: 'keep' }, 'a'), { action: 'copy', value: 'a' });
  assert.deepEqual(passwordToSave(true, { action: 'set', value: 'x' }, 'a'), { action: 'set', value: 'x' });
  assert.deepEqual(passwordToSave(true, { action: 'set', value: '' }, 'a'), { action: 'clear' });
  assert.deepEqual(passwordToSave(false, { action: 'keep' }, 'a'), { action: 'keep' });
});
