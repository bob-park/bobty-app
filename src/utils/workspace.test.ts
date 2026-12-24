import assert from 'node:assert/strict';
import { test } from 'node:test';

import { paneIds } from './splitTree.ts';
import type { Workspace } from './workspace.ts';
import {
  closePane,
  detachPane,
  focusStep,
  isEdited,
  joinTab,
  moveTab,
  openTab,
  serverOf,
  splitPane,
  tabStep,
  toolSession,
} from './workspace.ts';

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

void test('tabStep goes round: vault, SFTP, servers', () => {
  const w = empty();
  openTab(w, 'h1');
  tabStep(w, 1);
  assert.equal(w.activeTab, 'vault');
  tabStep(w, 1);
  assert.equal(w.activeTab, 'sftp');
  tabStep(w, 1);
  assert.equal(w.activeTab, w.tabs[0].id);
  tabStep(w, -1);
  assert.equal(w.activeTab, 'sftp');
});

void test('joinTab puts the shown tab to the right of the previous one, the first tab next to the second', () => {
  const w = empty();
  openTab(w, 'h1');
  const before = structuredClone(w);
  joinTab(w);
  assert.deepEqual(w, before, 'nothing to join');

  openTab(w, 'h2');
  const [a, b] = w.tabs.map((t) => t.activePaneId);
  joinTab(w);
  assert.equal(w.tabs.length, 1);
  assert.deepEqual(paneIds(w.tabs[0].layout), [a, b]);
  assert.equal(w.tabs[0].activePaneId, b);

  detachPane(w, b);
  w.activeTab = w.tabs[0].id;
  joinTab(w);
  assert.deepEqual(paneIds(w.tabs[0].layout), [b, a]);
  assert.equal(w.activeTab, w.tabs[0].id);

  w.activeTab = 'vault';
  const inVault = structuredClone(w);
  joinTab(w);
  assert.deepEqual(w, inVault);
});

void test('a pane may run a task, and a split of it opens a shell', () => {
  const w = empty();
  openTab(w, 'h1');
  const task = { kind: 'dockerLogs' as const, id: 'abc', name: 'db' };
  splitPane(w, w.tabs[0].activePaneId, 'bottom', task);
  const logs = w.tabs[0].activePaneId;
  assert.deepEqual(w.panes[logs].task, task);
  splitPane(w, logs, 'right');
  assert.equal(w.panes[w.tabs[0].activePaneId].task, undefined);
});

void test('isEdited tells that a host now names another server than the pane is on', () => {
  const host = { username: 'bob', address: 'a.example', port: 22 };
  const server = serverOf(host);

  assert.equal(server, 'bob@a.example:22');
  assert.equal(isEdited({ server }, host), false);
  assert.equal(isEdited({ server }, { ...host, address: 'b.example' }), true);
  assert.equal(isEdited({ server }, { ...host, port: 2222 }), true);
  // Not connected yet, or the host is deleted.
  assert.equal(isEdited({}, host), false);
  assert.equal(isEdited({ server }, undefined), false);
});

void test('toolSession is the oldest connection to the same server', () => {
  const w = empty();
  const open = (hostId: string, sessionId: number, server: string) => {
    openTab(w, hostId);
    const pane = w.panes[w.tabs.at(-1)!.activePaneId];
    Object.assign(pane, { sessionId, server, status: 'connected' });

    return pane;
  };
  const old = open('h1', 1, 'a');
  const edited = open('h1', 2, 'b');
  const other = open('h2', 3, 'a');
  const second = open('h1', 4, 'b');

  assert.equal(toolSession(w.panes, second), 2);
  assert.equal(toolSession(w.panes, old), 1);
  assert.equal(toolSession(w.panes, other), 3);
  edited.status = 'closed';
  assert.equal(toolSession(w.panes, second), 4);
  assert.equal(toolSession(w.panes, edited), 4);
  second.status = 'connecting';
  assert.equal(toolSession(w.panes, second), undefined);
});
