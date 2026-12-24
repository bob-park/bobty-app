import type { Stats } from '@/domain/tools/apis/stats.dto';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addSample, rates } from './stats.ts';

const sample = (rest: Partial<Stats> = {}): Stats => ({
  uptimeMs: 100_000,
  cpuBusy: 1_000,
  cpuTotal: 5_000,
  memUsed: 0,
  memTotal: 0,
  netIn: 10,
  netOut: 20,
  disks: [],
  os: '',
  kernel: '',
  ...rest,
});

void test('rates compares two samples over the server’s own time', () => {
  const next = sample({
    uptimeMs: 102_000,
    cpuBusy: 1_100,
    cpuTotal: 5_200,
    netIn: 10 + 1024 * 1024,
    netOut: 20 + 2048,
  });

  assert.deepEqual(rates(sample(), next), { cpu: 0.5, netIn: 512 * 1024, netOut: 1024 });
});

void test('rates needs two samples of the same run', () => {
  assert.equal(rates(sample(), sample()), undefined);
  assert.equal(rates(sample(), sample({ uptimeMs: 5_000, cpuBusy: 1, cpuTotal: 2 })), undefined);
  assert.equal(rates(sample(), sample({ uptimeMs: 103_000, cpuTotal: 5_100, netIn: 0 })), undefined);
  assert.equal(rates(sample(), sample({ uptimeMs: 103_000 })), undefined);
});

void test('addSample keeps five minutes and starts over after a reboot', () => {
  let samples: Stats[] = [];

  for (let s = 0; s <= 400; s += 3) {
    samples = addSample(samples, sample({ uptimeMs: s * 1000 }));
  }

  assert.equal(samples.length, 101);
  assert.equal(samples[0].uptimeMs, 99_000);
  assert.equal(addSample(samples, sample({ uptimeMs: 1000 })).length, 1);
});
