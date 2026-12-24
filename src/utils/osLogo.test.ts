import assert from 'node:assert/strict';
import { test } from 'node:test';

import { osLogo } from './osLogo.ts';

void test('known systems have their own logo', () => {
  assert.equal(osLogo('ubuntu').name, 'Ubuntu');
  assert.equal(osLogo('opensuse-leap').name, 'openSUSE');
});

void test('every other system shows the Linux logo', () => {
  assert.equal(osLogo('amzn').name, 'Linux');
  assert.equal(osLogo('constructor').name, 'Linux');
});
