import type { Host } from '@/domain/vault/apis/hosts.dto';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { FolderNode } from './folderTree.ts';
import {
  canMoveTo,
  folderContent,
  folderPath,
  folderPathName,
  folderTree,
  lastingFolder,
  movedHost,
  parseOpenFolders,
  subtreeIds,
  visibleRows,
} from './folderTree.ts';

const host = (name: string, groupId?: string): Host => ({
  id: name,
  name,
  address: `${name}.example.com`,
  port: 22,
  username: 'deploy',
  authKind: 'password',
  hasPassword: false,
  passwordLost: false,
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

void test('canMoveTo refuses the folder itself, those below and where it already is', () => {
  const to = (id: string, target?: string) =>
    canMoveTo(GROUPS, { kind: 'folder', folder: GROUPS.find((group) => group.id === id)! }, target);

  assert.deepEqual([to('prod', 'prod'), to('prod', 'web2'), to('prod', 'eu')], [false, false, false]);
  assert.equal(to('prod', 'dev'), true);
  assert.equal(to('prod'), false);
  assert.equal(to('eu', 'web2'), false);
  assert.equal(to('eu'), true);
  assert.equal(to('eu', 'missing'), false);
});

void test('canMoveTo takes a host in an unknown folder as one at the top', () => {
  const to = (groupId?: string, target?: string) =>
    canMoveTo(GROUPS, { kind: 'host', host: host('a', groupId) }, target);

  assert.equal(to('prod', 'prod'), false);
  assert.equal(to('prod', 'eu'), true);
  assert.equal(to('prod'), true);
  assert.equal(to('deleted'), false);
  assert.equal(to('deleted', 'prod'), true);
  assert.equal(to('prod', 'missing'), false);
});

void test('movedHost changes only the folder', () => {
  const common = { address: 'a.example.com', port: 2222, username: 'deploy', tags: ['web', 'eu'] };
  const byKey = { ...host('a', 'prod'), ...common, authKind: 'key' as const, keyId: 'k1', os: 'ubuntu', updatedAt: 7 };
  const byPassword = { ...host('b'), ...common, hasPassword: true, updatedAt: 8 };

  assert.deepEqual(movedHost(byKey, 'eu'), {
    ...common,
    id: 'a',
    basedOn: 7,
    name: 'a',
    authKind: 'key',
    password: { action: 'keep' },
    keyId: 'k1',
    groupId: 'eu',
  });
  assert.deepEqual(movedHost(byPassword), {
    ...common,
    id: 'b',
    basedOn: 8,
    name: 'b',
    authKind: 'password',
    password: { action: 'keep' },
    keyId: undefined,
    groupId: undefined,
  });
});

test('counts everything below a folder', () => {
  assert.deepEqual(folderContent(GROUPS, HOSTS, 'prod'), { folders: 3, servers: 3, lost: 0 });
  assert.deepEqual(folderContent(GROUPS, HOSTS, 'dev'), { folders: 0, servers: 0, lost: 0 });
});

void test('folderContent counts the servers that log in with a password this device lost', () => {
  const hosts = [
    { ...host('a', 'eu'), passwordLost: true },
    { ...host('b', 'eu'), passwordLost: true, authKind: 'key' as const },
    host('c', 'eu'),
  ];

  assert.equal(folderContent(GROUPS, hosts, 'prod').lost, 1);
});

void test('lastingFolder is the folder, or the nearest one above it that is left', () => {
  const path = folderPath(GROUPS, 'eu');
  const without = (...ids: string[]) => GROUPS.filter((group) => !ids.includes(group.id));

  assert.equal(lastingFolder(GROUPS, path, 'eu'), 'eu');
  assert.equal(lastingFolder(without('eu'), path, 'eu'), 'web2');
  assert.equal(lastingFolder(without('eu', 'web2'), path, 'eu'), 'prod');
  assert.equal(lastingFolder(without('eu', 'web2', 'prod'), path, 'eu'), undefined);
  assert.equal(lastingFolder(GROUPS, path, 'dev'), 'dev');
  assert.equal(lastingFolder(GROUPS, path, undefined), undefined);
});
