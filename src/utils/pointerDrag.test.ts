import assert from 'node:assert/strict';
import { test } from 'node:test';

import { startPointerDrag } from './pointerDrag.ts';

/** Starts a drag at 0,0 and logs what it calls. */
function start() {
  const target = new EventTarget();
  const log: string[] = [];

  Object.assign(globalThis, { window: target });
  startPointerDrag({ clientX: 0, clientY: 0 } as React.PointerEvent, {
    onMove: (e) => log.push(`move ${e.clientX}`),
    onDrop: () => log.push('drop'),
    onEnd: () => log.push('end'),
  });

  const send = (type: string, props: object = {}) =>
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), props));

  return {
    log,
    move: (x: number, buttons = 1) => send('pointermove', { clientX: x, clientY: 0, buttons }),
    up: () => send('pointerup'),
    key: (key: string) => send('keydown', { key }),
  };
}

void test('a drag drops once, after its end', () => {
  const { log, move, up } = start();

  move(10);
  move(20);
  up();
  up();
  move(30);

  assert.deepEqual(log, ['move 10', 'move 20', 'end', 'drop']);
});

void test('a click does not drop', () => {
  const { log, move, up } = start();

  move(3);
  up();

  assert.deepEqual(log, ['end']);
});

void test('a missed release ends the drag without a drop', () => {
  const { log, move, up } = start();

  move(10);
  // Another button is no reason to go on.
  move(20, 2);
  move(30);
  up();

  assert.deepEqual(log, ['move 10', 'end']);
});

void test('a release missed before the threshold starts no drag later', () => {
  const { log, move, up } = start();

  move(10, 0);
  move(20);
  up();

  assert.deepEqual(log, ['end']);
});

void test('Escape cancels', () => {
  const { log, move, up, key } = start();

  move(10);
  key('Escape');
  move(20);
  up();

  assert.deepEqual(log, ['move 10', 'end']);
});
