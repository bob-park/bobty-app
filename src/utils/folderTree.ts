import type { Group } from '@/domain/vault/apis/groups.dto';
import type { Host, HostInput } from '@/domain/vault/apis/hosts.dto';

export const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export interface FolderNode {
  group: Group;
  depth: number;
  /** With all folders below. */
  count: number;
  children: FolderNode[];
}

export type Moving = { kind: 'host'; host: Host } | { kind: 'folder'; folder: Group };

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

/** How much is below a folder, at any depth. */
export function folderContent(groups: Group[], hosts: Host[], id: string) {
  const ids = subtreeIds(groups, id);
  const servers = hosts.filter((host) => host.groupId && ids.includes(host.groupId));

  return {
    folders: ids.length - 1,
    servers: servers.length,
    /** Servers a copy would leave without their password. */
    lost: servers.filter((host) => host.authKind === 'password' && host.passwordLost).length,
  };
}

/** The folder `id`, or once it is deleted the nearest one left of its former `path`: its servers went there too. */
export function lastingFolder(groups: Group[], path: Group[], id?: string): string | undefined {
  const exists = (folderId: string) => groups.some((group) => group.id === folderId);

  return !id || exists(id)
    ? id
    : [...path]
        .reverse()
        .map((group) => group.id)
        .find(exists);
}

/** Where it may go; `undefined` is the top level. Not where it already is, nor inside itself. */
export function canMoveTo(groups: Group[], moving: Moving, target?: string): boolean {
  const known = (id?: string) => groups.find((group) => group.id === id)?.id;
  const parentId = moving.kind === 'host' ? moving.host.groupId : moving.folder.parentId;

  // An item in an unknown folder is shown at the top.
  if (target !== known(target) || target === known(parentId)) {
    return false;
  }

  return !target || moving.kind === 'host' || !subtreeIds(groups, moving.folder.id).includes(target);
}

/** The input that saves a host unchanged in another folder. */
export function movedHost(host: Host, groupId?: string): HostInput {
  const { id, updatedAt, name, address, port, username, authKind, keyId, tags } = host;

  return {
    id,
    basedOn: updatedAt,
    name,
    address,
    port,
    username,
    authKind,
    password: { action: 'keep' },
    keyId,
    groupId,
    tags,
  };
}

/** The rows on screen: each folder, then the rows of its children when open. */
export function visibleRows(nodes: FolderNode[], open: string[]): FolderNode[] {
  return nodes.flatMap((node) => [node, ...(open.includes(node.group.id) ? visibleRows(node.children, open) : [])]);
}

/** The ids of the open folders, as stored. `[]` when unreadable. */
export function parseOpenFolders(text: string): string[] {
  try {
    const ids: unknown = JSON.parse(text);

    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
