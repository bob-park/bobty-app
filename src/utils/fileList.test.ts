import type { FileEntry } from '@/domain/files/apis/files.dto';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatModified, formatSize, visibleFiles } from './fileList.ts';

const entry = (name: string, extra: Partial<FileEntry> = {}): FileEntry => ({
  path: `/${name}`,
  name,
  kind: 'file',
  leadsToFolder: false,
  isHidden: name.startsWith('.'),
  size: 0,
  ...extra,
});
const folder = (name: string) => entry(name, { kind: 'folder', leadsToFolder: true });
const base = { sort: 'name', desc: false, hidden: false, query: '' } as const;
const names = (entries: FileEntry[], o: Partial<Parameters<typeof visibleFiles>[1]> = {}) =>
  visibleFiles(entries, { ...base, ...o }).map((e) => e.name);

void test('folders come first, in natural order, whatever the direction', () => {
  const files = [entry('a10'), entry('a2'), folder('z'), entry('B'), folder('c'), entry('가')];
  assert.deepEqual(names(files), ['c', 'z', 'a2', 'a10', 'B', '가']);
  assert.deepEqual(names(files, { desc: true }), ['z', 'c', '가', 'B', 'a10', 'a2']);
});

void test('sorts by size and date, with the name as the second key', () => {
  const files = [entry('b', { size: 1, modified: 3 }), entry('a', { size: 1, modified: 1 }), entry('c', { size: 9 })];
  assert.deepEqual(names(files, { sort: 'size' }), ['a', 'b', 'c']);
  assert.deepEqual(names(files, { sort: 'size', desc: true }), ['c', 'a', 'b']);
  assert.deepEqual(names(files, { sort: 'modified' }), ['c', 'a', 'b'], 'an unknown date is the oldest');
});

void test('hides dot files unless asked, and searches without case or composition', () => {
  const files = [entry('.env'), entry('Readme.md'), entry('\u1112\u1161\u11ab\u1100\u1173\u11af')];
  assert.deepEqual(names(files), ['Readme.md', files[2].name]);
  assert.deepEqual(names(files, { hidden: true, query: 'E' }), ['.env', 'Readme.md']);
  assert.deepEqual(names(files, { query: '한글' }), [files[2].name]);
});

void test('formatSize', () => {
  const sizes = [0, 1023, 1024, 50_541_363, 1024 ** 3 * 5, 1024 * 1024 - 1];
  assert.deepEqual(
    sizes.map((n) => formatSize(n, 'en')),
    ['0 B', '1,023 B', '1.0 KB', '48.2 MB', '5.0 GB', '1.0 MB'],
  );
});

void test('formatModified shows the time only within this year', () => {
  const now = new Date(2026, 11, 23, 12).getTime();
  const at = (y: number) => new Date(y, 1, 3, 14, 5).getTime();
  assert.match(formatModified(at(2026), 'en', now), /14:05|2:05/);
  assert.match(formatModified(at(2024), 'en', now), /2024/);
  assert.equal(formatModified(undefined, 'en', now), '');
});
