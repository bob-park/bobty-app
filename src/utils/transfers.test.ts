import type { Transfer } from '@/domain/files/apis/transfers.dto';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { badge, dropPane, isBrief, nextQuestion, percent, progressText, shownTransfers } from './transfers.ts';

const texts = {
  waiting: 'waiting',
  scanning: (n: number) => `scanning ${n}`,
  fileCount: (done: number, total: number) => `${done}/${total}`,
};
const transfer = (extra: Partial<Transfer> = {}): Transfer => ({
  id: 1,
  hostId: 'h',
  hostName: 'web',
  direction: 'upload',
  name: 'a',
  isFolder: false,
  folder: '/',
  status: 'running',
  doneBytes: 0,
  totalBytes: 0,
  bytesPerSecond: 0,
  doneFiles: 0,
  totalFiles: 1,
  skippedLinks: 0,
  skippedFiles: 0,
  failedFiles: 0,
  failures: [],
  ...extra,
});
const text = (extra: Partial<Transfer>) => progressText(transfer(extra), 'en', texts);

void test('progressText for a file, a folder, scanning and an empty file', () => {
  assert.equal(
    text({ doneBytes: 689 * 1024 ** 2, totalBytes: 1013.2 * 1024 ** 2, bytesPerSecond: 6.2 * 1024 ** 2 }),
    '68% · 689.0 MB / 1,013.2 MB · 6.2 MB/s',
  );
  assert.equal(
    text({ isFolder: true, doneBytes: 42, totalBytes: 100, doneFiles: 128, totalFiles: 340 }),
    '128/340 · 42% · 42 B / 100 B',
  );
  assert.equal(text({ status: 'scanning', totalFiles: 17 }), 'scanning 17');
  assert.equal(text({ status: 'waiting' }), 'waiting');
  assert.equal(text({}), '0% · 0 B / 0 B · 0 B/s');
});

void test('percent stays between 0 and 100', () => {
  assert.equal(percent(transfer({ status: 'done' })), 100);
  assert.equal(percent(transfer({ doneBytes: 12, totalBytes: 10 })), 100);
  assert.equal(percent(transfer({ isFolder: true, doneFiles: 1, totalFiles: 4 })), 25, 'only empty files');
});

void test('badge counts what is not over, and says when an answer is needed', () => {
  assert.deepEqual(badge([]), { running: 0, asking: false });
  const list = (['waiting', 'scanning', 'running', 'done', 'failed', 'cancelled'] as const).map((status) =>
    transfer({ status }),
  );
  assert.deepEqual(badge(list), { running: 3, asking: false });
  list[0].question = { kind: 'unsafe', id: 9, path: '/a' };
  assert.deepEqual(badge(list), { running: 3, asking: true });
});

void test('shownTransfers puts first what needs attention, and the newest of what is over', () => {
  const list = [
    transfer({ id: 1, status: 'done' }),
    transfer({ id: 2, status: 'waiting' }),
    transfer({ id: 3, status: 'running' }),
    transfer({ id: 4, status: 'cancelled' }),
    transfer({ id: 5, status: 'failed' }),
    transfer({ id: 6, question: { kind: 'unsafe', id: 9, path: '/a' } }),
  ];
  const ids = (limit: number) => shownTransfers(list, limit).map((t) => t.id);
  assert.deepEqual(ids(10), [6, 3, 2, 5, 4, 1]);
  assert.deepEqual(ids(2), [6, 3]);
});

void test('isBrief: only what the user has nothing to learn from goes away by itself', () => {
  assert.equal(isBrief(transfer({ status: 'done', skippedFiles: 2 })), true);
  assert.equal(isBrief(transfer({ status: 'cancelled' })), true);
  assert.equal(isBrief(transfer({ status: 'done', skippedLinks: 1 })), false);
  assert.equal(isBrief(transfer({ status: 'failed' })), false);
  assert.equal(isBrief(transfer()), false);
});

void test('nextQuestion: the one asked for, else the first that was not put off', () => {
  const asks = (id: number) => transfer({ id, question: { kind: 'unsafe', id: id * 10, path: '/a' } });
  const list = [transfer({ id: 1 }), asks(2), asks(3)];

  assert.equal(nextQuestion(list, [], undefined)?.id, 2);
  assert.equal(nextQuestion(list, [20], undefined)?.id, 3);
  assert.equal(nextQuestion(list, [20, 30], undefined), undefined);
  assert.equal(nextQuestion(list, [], 3)?.id, 3);
  assert.equal(nextQuestion(list, [20, 30], 2)?.id, 2);
  // Answered meanwhile.
  assert.equal(nextQuestion(list, [20], 1)?.id, 3);
});

void test('dropPane finds the pane under a physical position', () => {
  const rects = [
    { side: 'local', left: 0, top: 50, right: 100, bottom: 200 },
    { side: 'remote', left: 120, top: 50, right: 220, bottom: 200 },
  ];
  assert.equal(dropPane(rects, 130, 60, 1), 'remote');
  assert.equal(dropPane(rects, 260, 120, 2), 'remote');
  assert.equal(dropPane(rects, 130, 120, 2), 'local');
  assert.equal(dropPane(rects, 110, 60, 1), undefined);
  assert.equal(dropPane(rects, 130, 60, 2), undefined);
});
