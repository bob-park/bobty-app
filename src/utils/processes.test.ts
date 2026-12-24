import type { Processes } from '@/domain/tools/apis/processes.dto';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { usage, visibleRows } from './processes.ts';

const sample = (uptimeMs: number, ticks: Record<number, number>): Processes => ({
  uptimeMs,
  list: Object.entries(ticks).map(([pid, t]) => ({
    pid: Number(pid),
    name: `p${pid}`,
    user: 'root',
    ticks: t,
    memory: 1,
  })),
});

void test('usage is the share of one core between two samples', () => {
  const rows = usage(sample(10_000, { 1: 100, 2: 50, 3: 500 }), sample(12_000, { 1: 200, 2: 50, 3: 10, 4: 900 }));

  assert.deepEqual(
    rows.map(({ pid, cpu }) => [pid, cpu]),
    [
      [1, 0.5],
      [2, 0],
      [3, 0],
      [4, 0],
    ],
  );
});

void test('usage is unknown without an earlier sample', () => {
  const now = sample(10_000, { 1: 100 });

  assert.equal(usage(undefined, now)[0].cpu, undefined);
  assert.equal(usage(sample(20_000, { 1: 1 }), now)[0].cpu, undefined);
});

void test('visibleRows searches and sorts', () => {
  const rows = [
    { pid: 7, name: 'node', user: 'deploy', cpu: 0.2, memory: 300 },
    { pid: 12, name: 'Nginx', user: 'www', cpu: 0.2, memory: 20 },
    { pid: 71, name: 'java', user: 'root', cpu: 0.9, memory: 600 },
  ];
  const pids = (o: Partial<Parameters<typeof visibleRows>[1]>) =>
    visibleRows(rows, { query: '', sort: 'cpu', desc: true, ...o }).map((r) => r.pid);

  assert.deepEqual(pids({}), [71, 7, 12]);
  assert.deepEqual(pids({ sort: 'memory', desc: false }), [12, 7, 71]);
  assert.deepEqual(pids({ sort: 'name', desc: false }), [71, 12, 7]);
  assert.deepEqual(pids({ query: 'NG' }), [12]);
  assert.deepEqual(pids({ query: 'deploy' }), [7]);
  assert.deepEqual(pids({ query: '71' }), [71]);
});
