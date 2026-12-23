import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Selection } from './selection.ts';
import { NOTHING, keepExisting, moveSelection, select, selectAll } from './selection.ts';

const PATHS = ['a', 'b', 'c', 'd', 'e'];

void test('a click selects one, a modifier adds or removes, shift takes a range', () => {
  let s: Selection = select(NOTHING, PATHS, 'b', 'one');
  assert.deepEqual(s.paths, ['b']);
  s = select(s, PATHS, 'd', 'toggle');
  assert.deepEqual(s.paths, ['b', 'd']);
  s = select(s, PATHS, 'b', 'toggle');
  assert.deepEqual(s.paths, ['d']);
  s = select(s, PATHS, 'c', 'one');
  s = select(s, PATHS, 'e', 'range');
  assert.deepEqual(s.paths, ['c', 'd', 'e']);
  s = select(s, PATHS, 'a', 'range');
  assert.deepEqual(s.paths, ['a', 'b', 'c'], 'from the same start');
  assert.deepEqual(select(NOTHING, PATHS, 'b', 'range').paths, ['a', 'b']);
});

void test('arrows move, stop at the ends, and extend with shift', () => {
  let s = moveSelection(NOTHING, PATHS, 1, false);
  assert.deepEqual(s.paths, ['a']);
  s = moveSelection(s, PATHS, -1, false);
  assert.deepEqual(s.paths, ['a']);
  s = moveSelection(s, PATHS, 1, true);
  s = moveSelection(s, PATHS, 1, true);
  assert.deepEqual([s.paths, s.focus], [['a', 'b', 'c'], 'c']);
  s = moveSelection(s, PATHS, -1, true);
  assert.deepEqual(s.paths, ['a', 'b']);
  assert.deepEqual(moveSelection(NOTHING, PATHS, -1, false).paths, ['e']);
  assert.deepEqual(moveSelection(NOTHING, [], 1, false), NOTHING);
});

void test('a refresh keeps what still exists', () => {
  const s = selectAll(PATHS);
  assert.deepEqual(s.paths, PATHS);
  assert.deepEqual(keepExisting(s, ['b', 'x']).paths, ['b']);
  assert.equal(keepExisting(s, PATHS), s, 'unchanged, so nothing renders again');
  assert.equal(keepExisting({ paths: ['z'], anchor: 'z', focus: 'z' }, PATHS).focus, undefined);
});
