import type { HistoryEntry } from '@/domain/files/apis/history.dto';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupByDay, historySize } from './transferHistory.ts';

void test('historySize shows both sizes only when something is missing', () => {
  const size = (status: HistoryEntry['status'], doneBytes: number, totalBytes: number) =>
    historySize({ status, doneBytes, totalBytes }, 'en');

  assert.equal(size('done', 1024, 1024), '1.0 KB');
  assert.equal(size('done', 0, 0), '0 B');
  // The queue takes the size of what failed out again.
  assert.equal(size('failed', 0, 0), undefined);
  assert.equal(size('failed', 1024, 1024), '1.0 KB');
  assert.equal(size('cancelled', 1024, 2048), '1.0 KB / 2.0 KB');
});

void test('groupByDay goes by the calendar, not by 24 hours', () => {
  const at = (...date: [number, number, number, number, number]) =>
    ({ endedAt: new Date(...date).getTime() }) as HistoryEntry;
  const group = (history: HistoryEntry[]) =>
    groupByDay(history, 'en', { today: 'Today', yesterday: 'Yesterday' }, new Date(2026, 0, 1, 0, 30).getTime());
  const [today, late, early, before] = [
    at(2026, 0, 1, 0, 10),
    at(2025, 11, 31, 23, 50),
    at(2025, 11, 31, 1, 0),
    at(2025, 11, 30, 12, 0),
  ];

  assert.deepEqual(group([today, late, early, before]), [
    { day: 'Today', entries: [today] },
    { day: 'Yesterday', entries: [late, early] },
    { day: 'Dec 30, 2025', entries: [before] },
  ]);
  assert.deepEqual(group([]), []);
});

void test('groupByDay leaves the current year out', () => {
  const entry = { endedAt: new Date(2026, 4, 2).getTime() } as HistoryEntry;
  const now = new Date(2026, 5, 9).getTime();

  assert.equal(groupByDay([entry], 'en', { today: '', yesterday: '' }, now)[0].day, 'May 2');
});
