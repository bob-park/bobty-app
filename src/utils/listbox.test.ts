import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findByText, placeBelow, stepOption } from './listbox.ts';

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

test('findByText starts after the current option and ignores case', () => {
  assert.equal(findByText(['회사', '고객사'], '고', 0), 1);
  assert.equal(findByText(['Alpha', 'beta', 'also'], 'a', 0), 2);
  assert.equal(findByText(['Alpha', 'beta', 'also'], 'AL', 2), 0);
  assert.equal(findByText(['a'], 'x', 0), -1);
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
