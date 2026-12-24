import type { Group } from '@/domain/vault/apis/groups.dto';
import type { Host } from '@/domain/vault/apis/hosts.dto';

import { byName } from './hostList.ts';

export interface FolderNode {
  group: Group;
  depth: number;
  /** With all folders below. */
  count: number;
  children: FolderNode[];
}

/** The folders as a tree, siblings by name. Rust keeps it free of cycles and missing parents. */
export function folderTree(groups: Group[], hosts: Host[]): FolderNode[] {
  const build = (parentId: string | undefined, depth: number): FolderNode[] =>
    groups
      .filter((group) => group.parentId === parentId)
      .sort((a, b) => byName.compare(a.name, b.name))
      .map((group) => {
        const children = build(group.id, depth + 1);
        const own = hosts.filter((host) => host.groupId === group.id).length;

        return { group, depth, children, count: own + children.reduce((sum, child) => sum + child.count, 0) };
      });

  return build(undefined, 0);
}

/** The folder and those above it, top first. `[]` when unknown. */
export function folderPath(groups: Group[], id?: string): Group[] {
  const path: Group[] = [];

  for (let group = groups.find((g) => g.id === id); group; group = groups.find((g) => g.id === group?.parentId)) {
    path.unshift(group);
  }

  return path;
}

/** Like `prod / web`. */
export function folderPathName(groups: Group[], id?: string): string | undefined {
  const path = folderPath(groups, id);

  return path.length ? path.map((group) => group.name).join(' / ') : undefined;
}

/** The folder and every folder below it. */
export function subtreeIds(groups: Group[], id: string): string[] {
  return [id, ...groups.filter((group) => group.parentId === id).flatMap((group) => subtreeIds(groups, group.id))];
}

/** Folders whose name matches, with the folders above them. */
export function searchTree(nodes: FolderNode[], query: string): FolderNode[] {
  const text = query.trim().toLowerCase();

  if (!text) {
    return nodes;
  }

  return nodes.flatMap((node) => {
    const children = searchTree(node.children, text);

    return children.length || node.group.name.toLowerCase().includes(text) ? [{ ...node, children }] : [];
  });
}

/** The rows on screen: each folder, then the rows of its children when open. */
export function visibleRows(nodes: FolderNode[], open: string[] | 'all'): FolderNode[] {
  return nodes.flatMap((node) => [
    node,
    ...(open === 'all' || open.includes(node.group.id) ? visibleRows(node.children, open) : []),
  ]);
}
