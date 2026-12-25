import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createHangulInput } from './imeInput.ts';

// eslint-disable-next-line @rushstack/no-new-null -- `InputEvent.data` is null in the DOM
type Step = [inputType: string, data: string | null] | string;

/** Plays `input` events (as WebKit sent them) and plain keys; returns what a shell line would hold. */
function play(steps: Step[]) {
  let line = '';
  const unhandled: Step[] = [];
  const hangul = createHangulInput((text) => {
    for (const char of text) {
      line = char === '\x7f' ? line.slice(0, -1) : line + char;
    }
  });

  for (const step of steps) {
    if (typeof step === 'string') {
      line += step;
    } else if (!hangul.input(...step)) {
      unhandled.push(step);
    }
  }

  return { line, unhandled };
}

const T = 'insertText';
const R = 'insertReplacementText';

void test('a syllable rewritten while it is typed ends up whole', () => {
  // Recorded: 가나, where ㄴ first joins 가 and then moves on.
  const { line, unhandled } = play([[T, 'ㄱ'], [R, '가'], [R, '간'], [R, '가'], [T, '나'], [R, '나'], '\r']);

  assert.equal(line, '가나\r');
  assert.deepEqual(unhandled, []);
});

void test('backspace while composing removes one jamo', () => {
  // Recorded: 가나, Backspace, 다.
  const { line } = play([
    [T, 'ㄱ'],
    [R, '가'],
    [R, '간'],
    [R, '가'],
    [T, '나'],
    [R, 'ㄴ'],
    [R, 'ㄴ'],
    [T, 'ㄷ'],
    [R, '다'],
    [R, '다'],
    '\r',
  ]);

  assert.equal(line, '가ㄴ다\r');
});

void test('latin, digits and space after hangul are neither doubled nor dropped', () => {
  // Recorded: 한, then a and 1 arrive as keys, the space also as an input event.
  const { line, unhandled } = play([[T, 'ㅎ'], [R, '하'], [R, '한'], 'a', '1', ' ', [T, ' '], '\r']);

  assert.equal(line, '한a1 \r');
  assert.deepEqual(unhandled, [[T, ' ']]);
});

void test('a repeated rewrite sends nothing', () => {
  const sent: string[] = [];
  const hangul = createHangulInput((text) => sent.push(text));

  hangul.input(T, '나');
  hangul.input(R, '나');

  assert.deepEqual(sent, ['나']);
});

void test('other input is left to the terminal', () => {
  const sent: string[] = [];
  const hangul = createHangulInput((text) => sent.push(text));

  assert.equal(hangul.input(T, 'a'), false);
  assert.equal(hangul.input(R, 'café'), false);
  assert.equal(hangul.input('deleteContentBackward', null), false);
  assert.equal(hangul.input('insertFromPaste', '한글'), false);
  assert.deepEqual(sent, []);
});

void test('a rewrite after something else went to the shell deletes nothing', () => {
  // The syllable may no longer be what is before the cursor, e.g. after an arrow key or Tab.
  const sent: string[] = [];
  const hangul = createHangulInput((text) => sent.push(text));

  hangul.input(T, '하');
  hangul.commit();
  hangul.input(R, '하');
  hangul.input(R, '한');

  assert.deepEqual(sent, ['하', '한']);
});
