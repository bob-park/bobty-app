import assert from 'node:assert/strict';
import { test } from 'node:test';

import { passwordToSave } from './passwordInput.ts';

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
