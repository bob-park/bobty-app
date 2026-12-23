import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ACTIONS,
  assignShortcut,
  checkCombo,
  comboFromEvent,
  findConflict,
  formatCombo,
  resolveShortcuts,
} from './shortcuts.ts';

const none = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };

void test('defaults follow the design doc', () => {
  assert.deepEqual(resolveShortcuts('mac', {}), {
    search: 'Meta+KeyK',
    clear: 'Shift+Meta+KeyK',
    copy: 'Meta+KeyC',
    paste: 'Meta+KeyV',
    duplicateTab: 'Meta+KeyT',
    nextTab: 'Shift+Meta+BracketRight',
    prevTab: 'Shift+Meta+BracketLeft',
    splitRight: 'Meta+KeyD',
    splitDown: 'Shift+Meta+KeyD',
    nextPane: 'Meta+BracketRight',
    prevPane: 'Meta+BracketLeft',
    detachPane: 'Shift+Meta+KeyO',
    joinTab: 'Shift+Meta+KeyJ',
    closePane: 'Meta+KeyW',
    toggleSidebar: 'Meta+KeyB',
  });
  assert.deepEqual(resolveShortcuts('windows', {}), {
    search: 'Ctrl+Shift+KeyK',
    clear: 'Ctrl+Shift+KeyL',
    copy: 'Ctrl+Shift+KeyC',
    paste: 'Ctrl+Shift+KeyV',
    duplicateTab: 'Ctrl+Shift+KeyT',
    nextTab: 'Ctrl+Tab',
    prevTab: 'Ctrl+Shift+Tab',
    splitRight: 'Ctrl+Shift+KeyD',
    splitDown: 'Ctrl+Shift+KeyE',
    nextPane: 'Alt+Shift+BracketRight',
    prevPane: 'Alt+Shift+BracketLeft',
    detachPane: 'Ctrl+Shift+KeyO',
    joinTab: 'Ctrl+Shift+KeyJ',
    closePane: 'Ctrl+Shift+KeyW',
    toggleSidebar: 'Ctrl+Shift+KeyB',
  });
});

void test('every default is allowed and used once', () => {
  for (const platform of ['mac', 'windows'] as const) {
    const map = resolveShortcuts(platform, {});

    for (const action of ACTIONS) {
      assert.equal(checkCombo(platform, action, map[action]!), 'ok', `${platform} ${action}`);
      assert.equal(findConflict(map, action, map[action]!), undefined);
    }
  }
});

void test('a combo comes from the key position, not the typed letter', () => {
  assert.equal(comboFromEvent({ ...none, metaKey: true, code: 'KeyK', key: 'ㅏ' }), 'Meta+KeyK');
  assert.equal(
    comboFromEvent({ ctrlKey: true, altKey: true, shiftKey: true, metaKey: true, code: 'KeyK', key: 'k' }),
    'Ctrl+Alt+Shift+Meta+KeyK',
  );
  assert.equal(comboFromEvent({ ...none, shiftKey: true, code: 'ShiftLeft', key: 'Shift' }), undefined);
  assert.equal(comboFromEvent({ ...none, metaKey: true, code: '', key: 'k' }), undefined);
});

void test('keys the app or the shell needs are refused or flagged', () => {
  assert.equal(checkCombo('mac', 'clear', 'KeyK'), 'noModifier');
  assert.equal(checkCombo('mac', 'clear', 'Shift+KeyK'), 'noModifier');

  for (const code of ['KeyQ', 'KeyH', 'KeyM', 'Comma', 'KeyC', 'KeyV', 'KeyX', 'KeyA', 'KeyZ']) {
    assert.equal(checkCombo('mac', 'clear', `Meta+${code}`), 'reserved', code);
  }

  assert.equal(checkCombo('mac', 'copy', 'Meta+KeyC'), 'ok');
  assert.equal(checkCombo('mac', 'paste', 'Meta+KeyV'), 'ok');
  assert.equal(checkCombo('mac', 'paste', 'Meta+KeyC'), 'reserved');
  assert.equal(checkCombo('windows', 'clear', 'Ctrl+Comma'), 'reserved');
  assert.equal(checkCombo('windows', 'clear', 'Alt+F4'), 'reserved');
  assert.equal(checkCombo('mac', 'clear', 'Ctrl+KeyD'), 'warnCtrlLetter');
  assert.equal(checkCombo('windows', 'clear', 'Ctrl+KeyD'), 'warnCtrlLetter');
  assert.equal(checkCombo('windows', 'clear', 'Ctrl+Shift+KeyP'), 'ok');
});

void test('stored overrides replace defaults, null means no shortcut, unknown names are ignored', () => {
  const map = resolveShortcuts('mac', { clear: 'Meta+KeyL', copy: null, launch: 'Meta+KeyJ' });

  assert.equal(map.clear, 'Meta+KeyL');
  assert.equal(map.copy, undefined);
  assert.deepEqual(Object.keys(map), [...ACTIONS]);
});

void test('assigning a used key moves it, and a default is not stored', () => {
  const moved = assignShortcut('mac', {}, 'clear', 'Meta+KeyT');

  assert.deepEqual(moved, { clear: 'Meta+KeyT', duplicateTab: null });
  // Back to the default of `duplicateTab`, which `clear` holds by now.
  assert.deepEqual(assignShortcut('mac', moved, 'duplicateTab', 'Meta+KeyT'), { clear: null });
  assert.deepEqual(assignShortcut('mac', { clear: 'Meta+KeyL' }, 'clear', 'Shift+Meta+KeyK'), {});
  assert.deepEqual(assignShortcut('mac', {}, 'clear'), { clear: null });
});

void test('combos read like the platform writes them', () => {
  assert.equal(formatCombo('mac', 'Shift+Meta+KeyK'), '⇧⌘K');
  assert.equal(formatCombo('mac', 'Meta+BracketLeft'), '⌘[');
  assert.equal(formatCombo('windows', 'Ctrl+Shift+KeyL'), 'Ctrl+Shift+L');
  assert.equal(formatCombo('windows', 'Ctrl+Digit1'), 'Ctrl+1');
  assert.equal(formatCombo('windows', 'Ctrl+Tab'), 'Ctrl+Tab');
});
