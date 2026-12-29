import assert from 'node:assert/strict';
import { test } from 'node:test';

import { placeAt, placeBelow, stepOption } from './listbox.ts';

test('stepOption wraps and jumps', () => {
  assert.equal(stepOption(3, 2, 'ArrowDown'), 0);
  assert.equal(stepOption(3, 0, 'ArrowUp'), 2);
  assert.equal(stepOption(3, -1, 'ArrowDown'), 0);
  assert.equal(stepOption(3, -1, 'ArrowUp'), 2);
  assert.equal(stepOption(3, 1, 'Home'), 0);
  assert.equal(stepOption(3, 1, 'End'), 2);
  assert.equal(stepOption(3, 1, 'a'), undefined);
  assert.equal(stepOption(0, -1, 'ArrowDown'), undefined);
});

test('placeBelow prefers below, flips near the bottom and stays inside', () => {
  const view = { width: 900, height: 600 };
  const size = { width: 200, height: 300 };
  const anchor = (left: number, top: number) => ({ left, top, right: left + 100, bottom: top + 30 });

  assert.deepEqual(placeBelow(anchor(50, 100), size, view), { left: 50, top: 134, maxHeight: 458 });
  assert.deepEqual(placeBelow(anchor(50, 500), size, view), { left: 50, top: 196, maxHeight: 488 });
  assert.equal(placeBelow(anchor(800, 100), size, view).left, 692);
  // Too little room below, but still more than above.
  assert.deepEqual(placeBelow(anchor(50, 200), { width: 200, height: 900 }, view), {
    left: 50,
    top: 234,
    maxHeight: 358,
  });
});

test('a menu opens at the pointer and stays in the window', () => {
  const size = { width: 236, height: 300 };
  const view = { width: 900, height: 600 };
  assert.deepEqual(placeAt({ x: 100, y: 100 }, size, view), { left: 100, top: 100, maxHeight: 584 });
  assert.deepEqual(placeAt({ x: 880, y: 590 }, size, view), { left: 656, top: 292, maxHeight: 584 });
  assert.deepEqual(placeAt({ x: 100, y: 50 }, { width: 236, height: 700 }, view), {
    left: 100,
    top: 8,
    maxHeight: 584,
  });
});
