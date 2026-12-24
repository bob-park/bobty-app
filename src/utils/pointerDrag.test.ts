import assert from 'node:assert/strict';
import { test } from 'node:test';

import { startPointerDrag, swallowClick } from './pointerDrag.ts';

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
    down: () => send('pointerdown'),
    mouseDown: () => send('mousedown'),
    contextMenu: () => send('contextmenu'),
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

void test('a move that no longer has a button does not lose the drop', () => {
  const { log, move, up } = start();

  move(10);
  // WebKit reads the buttons late, so the last move can come without one before its pointerup.
  move(20, 0);
  up();

  assert.deepEqual(log, ['move 10', 'move 20', 'end', 'drop']);
});

void test('after a missed release the next press ends the drag without a drop', () => {
  const { log, move, up, down } = start();

  move(10);
  down();
  move(20);
  up();

  assert.deepEqual(log, ['move 10', 'end']);
});

void test('the mousedown of the press that starts the drag does not end it', () => {
  const { log, move, up, mouseDown } = start();

  mouseDown();
  move(10);
  up();

  assert.deepEqual(log, ['move 10', 'end', 'drop']);
});

// WebKit still counts the pointer as pressed, so the next press has no pointerdown.
void test('after a missed release a next press seen as move and mousedown ends the drag without a drop', () => {
  const { log, move, up, mouseDown } = start();

  mouseDown();
  move(10);
  move(20);
  mouseDown();
  up();

  assert.deepEqual(log, ['move 10', 'move 20', 'end']);
});

void test('the same when the release was missed before the threshold', () => {
  const { log, move, up, mouseDown } = start();

  mouseDown();
  move(20);
  mouseDown();
  up();

  assert.deepEqual(log, ['move 20', 'end']);
});

void test('the same when the next press is within the threshold', () => {
  const { log, move, up, mouseDown } = start();

  mouseDown();
  move(3);
  mouseDown();
  move(20);
  up();

  assert.deepEqual(log, ['end']);
});

void test('a context menu ends the drag without a drop', () => {
  const { log, move, up, contextMenu } = start();

  move(10);
  contextMenu();
  move(20);
  up();

  assert.deepEqual(log, ['move 10', 'end']);
});

void test('Escape cancels', () => {
  const { log, move, up, key } = start();

  move(10);
  key('Escape');
  move(20);
  up();

  assert.deepEqual(log, ['move 10', 'end']);
});

/** Whether a click sent now reaches the page. */
function clicks(target: EventTarget, detail: number) {
  const click = Object.assign(new Event('click'), { detail });

  target.dispatchEvent(click);

  return !click.cancelBubble;
}

void test('the click that ends a drag is swallowed, whatever its count', () => {
  const target = new EventTarget();

  Object.assign(globalThis, { window: target });
  swallowClick();

  // WebKit gives 0 after a slow drag.
  assert.equal(clicks(target, 0), false);
  assert.equal(clicks(target, 1), false);

  target.dispatchEvent(new Event('pointerdown'));
  assert.equal(clicks(target, 1), true);
});

void test('a click made with a key is not swallowed', () => {
  const target = new EventTarget();

  Object.assign(globalThis, { window: target });
  swallowClick();
  target.dispatchEvent(new Event('keydown'));

  assert.equal(clicks(target, 0), true);
});

void test('a drag cancelled with Escape still swallows the click of its release', () => {
  const { key, move } = start();
  const target = (globalThis as unknown as { window: EventTarget }).window;

  move(10);
  // As the hook does when a drag ends.
  target.addEventListener('keydown', () => swallowClick(), { capture: true, once: true });
  key('Escape');

  assert.equal(clicks(target, 1), false);
});
