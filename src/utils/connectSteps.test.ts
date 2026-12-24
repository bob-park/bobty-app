import assert from 'node:assert/strict';
import { test } from 'node:test';

import { connectSteps, showsSteps } from './connectSteps.ts';

const states = (...args: Parameters<typeof connectSteps>) => connectSteps(...args).map((s) => s.state);

test('steps before the current one are done, the rest wait', () => {
  assert.deepEqual(connectSteps('auth', false), [
    { step: 'tcp', state: 'done' },
    { step: 'handshake', state: 'done' },
    { step: 'auth', state: 'active' },
    { step: 'shell', state: 'waiting' },
  ]);
  assert.deepEqual(states('tcp', false), ['active', 'waiting', 'waiting', 'waiting']);
});

test('a failure marks the current step', () => {
  assert.deepEqual(states('auth', true), ['done', 'done', 'failed', 'waiting']);
});

test('the steps show while connecting and for a pane that never connected', () => {
  assert.equal(showsSteps('connecting', false), true);
  assert.equal(showsSteps('connecting', true), true);
  assert.equal(showsSteps('closed', false), true);
  assert.equal(showsSteps('closed', true), false);
  assert.equal(showsSteps('connected', false), false);
  assert.equal(showsSteps('connected', true), false);
});
