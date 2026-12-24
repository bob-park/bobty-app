import type { Host } from '@/domain/vault/apis/hosts.dto';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { HostFilter } from './hostList.ts';
import { allTags, folderCounts, visibleHosts } from './hostList.ts';

const host = (name: string, rest: Partial<Host> = {}): Host => ({
  id: name,
  name,
  address: `${name}.example.com`,
  port: 22,
  username: 'deploy',
  authKind: 'password',
  hasPassword: false,
  tags: [],
  createdAt: 0,
  updatedAt: 0,
  ...rest,
});

const HOSTS = [
  host('web-10', { groupId: 'prod', tags: ['web', 'prod'], createdAt: 1 }),
  host('web-2', { groupId: 'prod', tags: ['Web'], createdAt: 2 }),
  host('homelab', { username: 'bob', createdAt: 3 }),
  host('orphan', { groupId: 'deleted', createdAt: 4 }),
];

const names = (filter: Partial<HostFilter>) => {
  const { flat, hosts } = visibleHosts(HOSTS, ['prod'], { query: '', tags: [], sort: 'name', ...filter });

  return { flat, names: hosts.map((h) => h.name) };
};

void test('the first screen shows hosts outside folders, also of a missing folder', () => {
  assert.deepEqual(names({}), { flat: false, names: ['homelab', 'orphan'] });
});

void test('a folder shows its own hosts, in natural order', () => {
  assert.deepEqual(names({ folderId: 'prod' }), { flat: false, names: ['web-2', 'web-10'] });
});

void test('a search looks at every field in every folder', () => {
  assert.deepEqual(names({ query: ' WEB ' }), { flat: true, names: ['web-2', 'web-10'] });
  assert.deepEqual(names({ query: 'homelab.example', folderId: 'prod' }).names, ['homelab']);
  assert.deepEqual(names({ query: 'bob' }).names, ['homelab']);
  assert.deepEqual(names({ query: 'prod' }).names, ['web-10']);
});

void test('hosts must have every chosen tag', () => {
  assert.deepEqual(names({ tags: ['web'] }), { flat: true, names: ['web-2', 'web-10'] });
  assert.deepEqual(names({ tags: ['web', 'prod'] }).names, ['web-10']);
});

void test('sorting by added puts the newest first', () => {
  assert.deepEqual(names({ folderId: 'prod', sort: 'added' }).names, ['web-2', 'web-10']);
  assert.deepEqual(names({ sort: 'added' }).names, ['orphan', 'homelab']);
});

void test('allTags lists each tag once, whatever its case', () => {
  assert.deepEqual(allTags(HOSTS), ['prod', 'web']);
});

void test('folderCounts lists used folders by name', () => {
  const groups = [
    { id: 'empty', name: 'Empty' },
    { id: 'b', name: 'team 10' },
    { id: 'prod', name: 'team 2' },
  ];
  const counts = folderCounts([...HOSTS, host('x', { groupId: 'b' })], groups);

  assert.deepEqual(
    counts.map(({ group, count }) => [group.name, count]),
    [
      ['team 2', 2],
      ['team 10', 1],
    ],
  );
});

void test('folderCounts orders nested folders like the tree', () => {
  const groups = [
    { id: 'old', name: 'a (old)' },
    { id: 'b', name: 'b' },
    { id: 'ba', name: 'a', parentId: 'b' },
    { id: 'ab', name: 'b', parentId: 'a' },
    { id: 'a', name: 'a' },
  ];
  const counts = folderCounts(
    ['old', 'ba', 'ab', 'a'].map((groupId) => host(groupId, { groupId })),
    groups,
  );

  assert.deepEqual(
    counts.map(({ group, count }) => [group.id, count]),
    [
      ['a', 1],
      ['ab', 1],
      ['old', 1],
      ['ba', 1],
    ],
  );
});
