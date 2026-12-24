import type { Host } from '@/domain/vault/apis/hosts.dto';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { FolderNode } from './folderTree.ts';
import { folderPath, folderPathName, folderTree, parseOpenFolders, subtreeIds, visibleRows } from './folderTree.ts';

const host = (name: string, groupId?: string): Host => ({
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
  groupId,
});

const GROUPS = [
  { id: 'prod', name: 'prod' },
  { id: 'web10', name: 'web 10', parentId: 'prod' },
  { id: 'web2', name: 'web 2', parentId: 'prod' },
  { id: 'eu', name: 'eu', parentId: 'web2' },
  { id: 'dev', name: 'dev' },
];

const HOSTS = [host('a', 'prod'), host('b', 'eu'), host('c', 'eu'), host('d'), host('e', 'deleted')];

const TREE = folderTree(GROUPS, HOSTS);

const names = (nodes: FolderNode[]) => nodes.map((node) => node.group.name);

void test('folderTree sorts siblings by name and counts hosts below', () => {
  assert.deepEqual(names(TREE), ['dev', 'prod']);

  const [, prod] = TREE;
  const [web2, web10] = prod.children;

  assert.deepEqual(names(prod.children), ['web 2', 'web 10']);
  assert.deepEqual([prod.count, web2.count, web10.count], [3, 2, 0]);
  assert.equal(web2.children[0].depth, 2);
});

void test('folderPath lists folders from the top', () => {
  assert.deepEqual(
    folderPath(GROUPS, 'eu').map((group) => group.name),
    ['prod', 'web 2', 'eu'],
  );
  assert.equal(folderPathName(GROUPS, 'eu'), 'prod / web 2 / eu');
  assert.deepEqual(folderPath(GROUPS, 'missing'), []);
  assert.deepEqual(folderPath(GROUPS, undefined), []);
  assert.equal(folderPathName(GROUPS, undefined), undefined);
  assert.equal(folderPathName(GROUPS, 'missing'), undefined);
});

void test('subtreeIds includes the folder and all below', () => {
  assert.deepEqual(subtreeIds(GROUPS, 'web2'), ['web2', 'eu']);
});

void test('visibleRows lists rows of open folders in screen order', () => {
  assert.deepEqual(names(visibleRows(TREE, ['prod'])), ['dev', 'prod', 'web 2', 'web 10']);
  assert.deepEqual(names(visibleRows(TREE, ['prod', 'gone'])), ['dev', 'prod', 'web 2', 'web 10']);
  // Its folder is closed.
  assert.deepEqual(names(visibleRows(TREE, ['web2'])), ['dev', 'prod']);
});

void test('parseOpenFolders reads anything but a list of ids as no open folders', () => {
  assert.deepEqual(parseOpenFolders('["prod","web2"]'), ['prod', 'web2']);

  for (const text of ['', 'prod', '{"a":1}', '"prod"', 'null', '[1]']) {
    assert.deepEqual(parseOpenFolders(text), []);
  }
});
