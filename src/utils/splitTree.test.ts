import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Layout } from './splitTree.ts';
import { dividers, dropEdge, insertAt, paneIds, paneRects, removePane, setRatio } from './splitTree.ts';

const pane = (id: string): Layout => ({ type: 'pane', id });

void test('insertAt puts the new pane on the asked side', () => {
  for (const [edge, dir, order] of [
    ['left', 'row', ['b', 'a']],
    ['right', 'row', ['a', 'b']],
    ['top', 'column', ['b', 'a']],
    ['bottom', 'column', ['a', 'b']],
  ] as const) {
    const tree = insertAt(pane('a'), 'a', edge, pane('b'), 's');
    assert.equal(tree.type === 'split' && tree.dir, dir);
    assert.deepEqual(paneIds(tree), order);
  }
});

void test('inserting a split keeps its inner ratios', () => {
  const added = setRatio(insertAt(pane('b'), 'b', 'right', pane('c'), 's1'), 's1', 0.3);
  const tree = insertAt(pane('a'), 'a', 'right', added, 's2');
  assert.deepEqual(paneIds(tree), ['a', 'b', 'c']);
  assert.equal(dividers(tree).find((d) => d.id === 's1')?.ratio, 0.3);
});

void test('removePane collapses the parent', () => {
  const two = insertAt(pane('a'), 'a', 'right', pane('b'), 's1');
  const three = insertAt(two, 'b', 'bottom', pane('c'), 's2');
  assert.deepEqual(removePane(three, 'c'), two);
  assert.deepEqual(removePane(two, 'a'), pane('b'));
  assert.equal(removePane(pane('a'), 'a'), undefined);
  assert.deepEqual(removePane(two, 'missing'), two);
});

void test('paneRects fill the whole area', () => {
  let tree = insertAt(pane('a'), 'a', 'right', pane('b'), 's1');
  tree = insertAt(tree, 'b', 'bottom', pane('c'), 's2');
  tree = setRatio(tree, 's1', 0.25);
  const rects = paneRects(tree);
  assert.deepEqual(rects.a, { left: 0, top: 0, width: 0.25, height: 1 });
  assert.deepEqual(rects.c, { left: 0.25, top: 0.5, width: 0.75, height: 0.5 });
  const area = Object.values(rects).reduce((sum, r) => sum + r.width * r.height, 0);
  assert.ok(Math.abs(area - 1) < 1e-9);
});

void test('setRatio keeps both sides usable', () => {
  const tree = insertAt(pane('a'), 'a', 'right', pane('b'), 's');
  assert.equal(dividers(setRatio(tree, 's', -1))[0].ratio, 0.1);
  assert.equal(dividers(setRatio(tree, 's', 2))[0].ratio, 0.9);
});

void test('dropEdge takes the nearest edge, and nothing in the middle', () => {
  assert.equal(dropEdge(0.5, 0.5), undefined);
  assert.equal(dropEdge(0.1, 0.5), 'left');
  assert.equal(dropEdge(0.95, 0.5), 'right');
  assert.equal(dropEdge(0.1, 0.05), 'top');
  assert.equal(dropEdge(0.9, 0.95), 'bottom');
});
