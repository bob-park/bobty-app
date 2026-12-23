import assert from 'node:assert/strict';
import { test } from 'node:test';

import { paneIds } from './splitTree.ts';
import type { Workspace } from './workspace.ts';
import { closePane, detachPane, focusStep, moveTab, openTab, splitPane, tabStep } from './workspace.ts';

const empty = (): Workspace => ({ activeTab: 'vault', tabs: [], panes: {} });

void test('openTab opens and activates a tab, also twice for one host', () => {
  const w = empty();
  openTab(w, 'h1');
  openTab(w, 'h1');
  assert.equal(w.tabs.length, 2);
  assert.equal(w.activeTab, w.tabs[1].id);
  assert.equal(Object.keys(w.panes).length, 2);
});

void test('splitPane connects to the same host and focuses the new pane', () => {
  const w = empty();
  openTab(w, 'h1');
  const first = w.tabs[0].activePaneId;
  splitPane(w, first, 'right');
  const [a, b] = paneIds(w.tabs[0].layout);
  assert.equal(a, first);
  assert.equal(w.panes[b].hostId, 'h1');
  assert.equal(w.tabs[0].activePaneId, b);
  focusStep(w, 1);
  assert.equal(w.tabs[0].activePaneId, a);
  focusStep(w, -1);
  assert.equal(w.tabs[0].activePaneId, b);
});

void test('moveTab moves every pane and removes the source tab', () => {
  const w = empty();
  openTab(w, 'h1');
  splitPane(w, w.tabs[0].activePaneId, 'right');
  openTab(w, 'h2');
  const [source, target] = w.tabs;
  const moved = paneIds(source.layout);
  moveTab(w, source.id, target.activePaneId, 'left');
  assert.deepEqual(
    w.tabs.map((t) => t.id),
    [target.id],
  );
  assert.deepEqual(paneIds(w.tabs[0].layout).slice(0, 2), moved);
  assert.equal(w.activeTab, target.id);
  assert.equal(Object.keys(w.panes).length, 3);
});

void test('moving a tab onto its own pane changes nothing', () => {
  const w = empty();
  openTab(w, 'h1');
  const before = structuredClone(w);
  moveTab(w, w.tabs[0].id, w.tabs[0].activePaneId, 'left');
  assert.deepEqual(w, before);
});

void test('detachPane makes a tab, except from a tab with one pane', () => {
  const w = empty();
  openTab(w, 'h1');
  const first = w.tabs[0].activePaneId;
  const before = structuredClone(w);
  detachPane(w, first);
  assert.deepEqual(w, before);
  splitPane(w, first, 'bottom');
  detachPane(w, first);
  assert.equal(w.tabs.length, 2);
  assert.equal(w.tabs[1].activePaneId, first);
  assert.equal(w.activeTab, w.tabs[1].id);
  assert.notEqual(w.tabs[0].activePaneId, first);
});

void test('closing the last pane closes the tab and shows its neighbour, then the vault', () => {
  const w = empty();
  openTab(w, 'h1');
  openTab(w, 'h2');
  closePane(w, w.tabs[1].activePaneId);
  assert.equal(w.activeTab, w.tabs[0].id);
  closePane(w, w.tabs[0].activePaneId);
  assert.deepEqual(w, empty());
});

void test('closing a pane of a hidden tab keeps the visible tab', () => {
  const w = empty();
  openTab(w, 'h1');
  openTab(w, 'h2');
  closePane(w, w.tabs[0].activePaneId);
  assert.equal(w.activeTab, w.tabs[0].id);
});

void test('tabStep goes round through the vault', () => {
  const w = empty();
  openTab(w, 'h1');
  tabStep(w, 1);
  assert.equal(w.activeTab, 'vault');
  tabStep(w, -1);
  assert.equal(w.activeTab, w.tabs[0].id);
});
