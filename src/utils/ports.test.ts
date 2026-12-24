import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isWebPort, parsePort } from './ports.ts';

void test('parsePort reads one number or two', () => {
  assert.deepEqual(parsePort('3000'), { remote: 3000 });
  assert.deepEqual(parsePort('3000:8080'), { local: 3000, remote: 8080 });
  assert.deepEqual(parsePort(' 3000 : 8080 '), { local: 3000, remote: 8080 });
});

void test('parsePort refuses everything else', () => {
  for (const text of ['', '0', '65536', '0:80', '80:0', 'a', '1:2:3', '3000:', ':80', '-1', '1.5', '1e3']) {
    assert.equal(parsePort(text), undefined, text);
  }
});

void test('isWebPort knows the usual numbers', () => {
  for (const port of [80, 443, 3000, 3999, 4200, 5000, 5173, 8000, 8999, 9000]) {
    assert.ok(isWebPort(port), String(port));
  }

  for (const port of [22, 81, 2999, 4000, 5432, 6379, 7999, 9001]) {
    assert.ok(!isWebPort(port), String(port));
  }
});
