import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lastOctet, nameForCopy } from './hostCopy.ts';

test('finds the last part of an IPv4 address', () => {
  assert.deepEqual(lastOctet('192.168.0.11'), [10, 12]);
  assert.deepEqual(lastOctet('10.0.0.5'), [7, 8]);
});

test('finds nothing in other addresses', () => {
  for (const address of [
    'web.example.com',
    'fe80::1',
    '::ffff:10.0.0.5',
    '10.0.0',
    '1.2.3.4.5',
    '1.2.3.999',
    '10.0.0.5.nip.io',
    '',
  ]) {
    assert.equal(lastOctet(address), undefined, address);
  }
});

test('names a copy, but not after the old address', () => {
  const copyName = (name: string) => `${name} copy`;
  assert.equal(nameForCopy({ name: 'web', address: '10.0.0.5' }, copyName), 'web copy');
  assert.equal(nameForCopy({ name: '10.0.0.5', address: '10.0.0.5' }, copyName), '');
});
