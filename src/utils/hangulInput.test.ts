import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createHangulInput, isHangulKeyDown, replacedText } from './hangulInput.ts';

type Step = [inputType: string, data: string, replaced?: string] | string;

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
      hangul.commit();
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
  const { line, unhandled } = play([
    [T, 'ㄱ'],
    [R, '가', 'ㄱ'],
    [R, '간', '가'],
    [R, '가', '간'],
    [T, '나'],
    [R, '나', '나'],
    '\r',
  ]);

  assert.equal(line, '가나\r');
  assert.deepEqual(unhandled, []);
});

void test('backspace while composing removes one jamo', () => {
  // Recorded: 가나, Backspace, 다.
  const { line } = play([
    [T, 'ㄱ'],
    [R, '가', 'ㄱ'],
    [T, '나'],
    [R, 'ㄴ', '나'],
    [R, 'ㄴ', 'ㄴ'],
    [T, 'ㄷ'],
    [R, '다', 'ㄷ'],
    [R, '다', '다'],
    '\r',
  ]);

  assert.equal(line, '가ㄴ다\r');
});

void test('latin, digits and space after hangul are neither doubled nor dropped', () => {
  // Recorded: 한, then a and 1 arrive as keys, the space also as an input event.
  const { line, unhandled } = play([[T, 'ㅎ'], [R, '하', 'ㅎ'], [R, '한', '하'], 'a', '1', ' ', [T, ' '], '\r']);

  assert.equal(line, '한a1 \r');
  assert.deepEqual(unhandled, [[T, ' ']]);
});

void test('a rewrite to the same syllable sends nothing', () => {
  const sent: string[] = [];
  const hangul = createHangulInput((text) => sent.push(text));

  hangul.input(T, '나');
  hangul.input(R, '나', '나');

  assert.deepEqual(sent, ['나']);
});

void test('hangul turned into hanja replaces every syllable it stood for', () => {
  const { line, unhandled } = play([[T, '한'], [T, '자'], [R, '漢字', '한자'], '\r']);

  assert.equal(line, '漢字\r');
  assert.deepEqual(unhandled, []);
});

void test('other input is left to the terminal', () => {
  const sent: string[] = [];
  const hangul = createHangulInput((text) => sent.push(text));

  assert.equal(hangul.input(T, 'a'), false);
  assert.equal(hangul.input(R, 'café', 'cafe'), false);
  assert.equal(hangul.input(R, '가'), false);
  assert.equal(hangul.input('deleteContentBackward', ''), false);
  assert.equal(hangul.input('insertFromPaste', '한글'), false);
  assert.deepEqual(sent, []);
});

void test('a rewrite after something else went to the shell deletes nothing', () => {
  // The syllable may no longer be what is before the cursor, e.g. after an arrow key or Tab.
  const sent: string[] = [];
  const hangul = createHangulInput((text) => sent.push(text));

  hangul.input(T, '하');
  hangul.commit();
  hangul.input(R, '하', '하');
  hangul.input(R, '한', '하');

  assert.deepEqual(sent, ['하', '한']);
});

void test('what a rewrite replaced is read from the field before and after it', () => {
  assert.equal(replacedText('가나 ㄱ', '가나 가', '가'), 'ㄱ');
  assert.equal(replacedText('한자', '漢字', '漢字'), '한자');
  assert.equal(replacedText('가나', '가나', '나'), '나');
  // Not at the end of the field, or not what the event says: unknown.
  assert.equal(replacedText('가나', '다나', '다'), undefined);
  assert.equal(replacedText('가', '가나', '다'), undefined);
});

void test('the key of a hangul rewrite is kept from the terminal', () => {
  const key = (key: string, keyCode = 229, isComposing = false) => ({ key, keyCode, isComposing });

  assert.equal(isHangulKeyDown(key('ㄱ')), true);
  assert.equal(isHangulKeyDown(key('ㅏ')), true);
  assert.equal(isHangulKeyDown(key('Backspace')), true);
  // A plain backspace, another input method, and one that composes are the terminal's.
  assert.equal(isHangulKeyDown(key('Backspace', 8)), false);
  assert.equal(isHangulKeyDown(key('。')), false);
  assert.equal(isHangulKeyDown(key('ㄱ', 229, true)), false);
});
