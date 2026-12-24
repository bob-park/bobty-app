import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ago, checkPassphrase, describeSync } from './syncStatus.ts';

const s = {
  title: 'Sync',
  stopped: 'Sync stopped',
  intro: 'intro',
  syncing: 'syncing',
  offline: 'offline',
  paused: 'paused',
  synced: (when: string) => `synced ${when}`,
  justNow: 'just now',
  minutesAgo: (n: number) => `${n} min ago`,
  hoursAgo: (n: number) => `${n} h ago`,
  daysAgo: (n: number) => `${n} d ago`,
};
const errors = { UNKNOWN: 'unknown', SYNC_GONE: 'gone' };
const NOW = Date.UTC(2026, 11, 24, 12);
const MINUTE = 60_000;
const describe = (status: Parameters<typeof describeSync>[0]) => describeSync(status, NOW, s, errors);

test('every state says what it is', () => {
  assert.equal(describe({ state: 'off' }).detail, s.intro);
  assert.equal(describe({ state: 'syncing' }).detail, s.syncing);
  assert.equal(describe({ state: 'synced', at: NOW - 2 * MINUTE }).detail, s.synced('2 min ago'));
  assert.equal(describe({ state: 'offline', at: null }).detail, s.offline);
  assert.equal(describe({ state: 'paused', at: null }).detail, s.paused);
});

test('a stop gives the reason and the way out', () => {
  const stopped = (code: string) => describe({ state: 'stopped', code, at: null });

  assert.equal(stopped('SYNC_GONE').title, s.stopped);
  assert.equal(stopped('SYNC_GONE').detail, errors.SYNC_GONE);

  const actions = Object.fromEntries(
    [
      'SYNC_PASSPHRASE_CHANGED',
      'SYNC_PASSPHRASE_WRONG',
      'SYNC_TOKEN_REJECTED',
      'SYNC_TOKEN_SCOPE',
      'SYNC_GONE',
      'SYNC_TOO_NEW',
      'SYNC_DAMAGED',
      'SECRET_UNREADABLE',
      'KEYCHAIN',
    ].map((code) => [code, stopped(code).action]),
  );

  assert.deepEqual(actions, {
    SYNC_PASSPHRASE_CHANGED: 'unlock',
    SYNC_PASSPHRASE_WRONG: 'unlock',
    SYNC_TOKEN_REJECTED: 'token',
    SYNC_TOKEN_SCOPE: 'token',
    SYNC_GONE: 'create',
    SYNC_TOO_NEW: 'update',
    SYNC_DAMAGED: 'gist',
    SECRET_UNREADABLE: undefined,
    KEYCHAIN: undefined,
  });
});

test('ago', () => {
  assert.equal(ago(NOW - 59_000, NOW, s), s.justNow);
  // Another clock, or one that was set back.
  assert.equal(ago(NOW + MINUTE, NOW, s), s.justNow);
  assert.equal(ago(NOW - 2 * MINUTE, NOW, s), '2 min ago');
  assert.equal(ago(NOW - 90 * MINUTE, NOW, s), '1 h ago');
  assert.equal(ago(NOW - 3 * 24 * 60 * MINUTE, NOW, s), '3 d ago');
});

test('checkPassphrase', () => {
  assert.equal(checkPassphrase('짧은키', '짧은키'), 'short');
  assert.equal(checkPassphrase('123456789012', '123456789012'), undefined);
  assert.equal(checkPassphrase('123456789012', '123456789013'), 'different');
  // Typed in pieces, eleven Korean letters are still eleven.
  assert.equal(checkPassphrase('열한글자짜리암호입니다'.normalize('NFD'), ''), 'short');

  const twelve = '비밀번호는열두글자이상이';

  assert.equal(checkPassphrase(twelve.normalize('NFD'), twelve), undefined);
});
