import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keyUpdate } from './keyUpdate.ts';

const SAVED = { id: 'k', updatedAt: 7, hasPrivateKey: true, hasPassphrase: false };
const KEEP = { action: 'keep' } as const;

void test('a new name alone keeps the private key and the passphrase', () => {
  const result = keyUpdate(SAVED, { name: 'new', privateKey: KEEP, passphrase: { action: 'set', value: '' } });

  assert.deepEqual(result.update, { id: 'k', basedOn: 7, name: 'new', privateKey: KEEP, passphrase: undefined });
  assert.equal(result.nameOnly, true);
  assert.deepEqual(result.missing, []);
});

void test('a pasted or picked private key is not name-only', () => {
  const pasted = keyUpdate(SAVED, { name: 'k', privateKey: { action: 'set', value: 'PEM' }, passphrase: KEEP });
  const picked = keyUpdate(SAVED, { name: 'k', privateKey: KEEP, path: '/a/id', passphrase: KEEP });

  assert.deepEqual(pasted.update.privateKey, { action: 'set', value: 'PEM' });
  assert.equal(pasted.nameOnly, false);
  assert.deepEqual(picked.update.privateKey, { action: 'file', value: '/a/id' });
  assert.equal(picked.nameOnly, false);
});

void test('an emptied private key stops saving, unless a file replaces it', () => {
  const emptied = { name: '', privateKey: { action: 'set', value: '' }, passphrase: KEEP } as const;

  assert.deepEqual(keyUpdate(SAVED, emptied).missing, ['name', 'privateKey']);
  assert.deepEqual(keyUpdate(SAVED, { ...emptied, name: 'k', path: '/a/id' }).missing, []);
});

void test('a key without a private key may keep it empty and asks no passphrase', () => {
  const gone = { ...SAVED, hasPrivateKey: false };
  const result = keyUpdate(gone, {
    name: 'k',
    privateKey: { action: 'set', value: '' },
    passphrase: { action: 'set', value: 'typed' },
  });

  assert.deepEqual(result.missing, []);
  assert.equal(result.asksPassphrase, false);
  assert.equal(result.update.passphrase, undefined);
  assert.equal(result.nameOnly, true);
  assert.equal(keyUpdate(gone, { name: 'k', privateKey: KEEP, path: '/a/id', passphrase: KEEP }).asksPassphrase, true);
});

void test('a changed passphrase is sent, an emptied saved one as empty', () => {
  const locked = { ...SAVED, hasPassphrase: true };
  const changed = keyUpdate(locked, { name: 'k', privateKey: KEEP, passphrase: { action: 'set', value: 'pw' } });
  const emptied = keyUpdate(locked, { name: 'k', privateKey: KEEP, passphrase: { action: 'set', value: '' } });

  assert.equal(changed.update.passphrase, 'pw');
  assert.equal(changed.nameOnly, false);
  assert.equal(emptied.update.passphrase, '');
  assert.equal(emptied.nameOnly, false);
});
