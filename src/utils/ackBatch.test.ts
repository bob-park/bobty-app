import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createAckBatcher } from './ackBatch.ts';

void test('acks are sent once the threshold is reached, with the whole sum', () => {
  const sent: number[] = [];
  const ack = createAckBatcher((bytes) => sent.push(bytes), 100);

  ack(60);
  assert.deepEqual(sent, []);
  ack(50);
  assert.deepEqual(sent, [110]);
  ack(99);
  assert.deepEqual(sent, [110]);
  ack(1);
  assert.deepEqual(sent, [110, 100]);
});
