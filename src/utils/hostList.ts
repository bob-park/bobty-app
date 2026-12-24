import type { Group } from '@/domain/vault/apis/groups.dto';
import type { Host } from '@/domain/vault/apis/hosts.dto';

import type { FolderNode } from './folderTree.ts';
import { byName, folderTree } from './folderTree.ts';

export type HostSort = 'name' | 'added';

export interface HostFilter {
  query: string;
  tags: string[];
  /** The open folder. */
  folderId?: string;
  sort: HostSort;
}

const lower = (texts: string[]) => texts.map((text) => text.toLowerCase());

/** The hosts to show. A search or a tag looks in every folder: `flat`. */
export function visibleHosts(hosts: Host[], folderIds: string[], { query, tags, folderId, sort }: HostFilter) {
  const text = query.trim().toLowerCase();
  const flat = text !== '' || tags.length > 0;

  const shown = hosts.filter((host) => {
    if (!flat) {
      const own = host.groupId && folderIds.includes(host.groupId) ? host.groupId : undefined;

      return own === folderId;
    }

    const hostTags = lower(host.tags);

    return (
      lower([host.name, host.address, host.username, ...host.tags]).some((field) => field.includes(text)) &&
      lower(tags).every((tag) => hostTags.includes(tag))
    );
  });

  shown.sort((a, b) => (sort === 'added' ? b.createdAt - a.createdAt : byName.compare(a.name, b.name)));

  return { flat, hosts: shown };
}

/** The folders directly inside one (the top ones when `undefined`) that hold servers, sub-folders counted. */
export function childFolders(hosts: Host[], groups: Group[], parentId?: string) {
  const inside = (nodes: FolderNode[]): FolderNode[] | undefined => {
    for (const node of nodes) {
      const found = node.group.id === parentId ? node.children : inside(node.children);

      if (found) {
        return found;
      }
    }
  };
  const tree = folderTree(groups, hosts);

  return ((parentId ? inside(tree) : tree) ?? [])
    .filter(({ count }) => count > 0)
    .map(({ group, count }) => ({ group, count }));
}

/** Each tag once, ignoring case. The oldest host's spelling wins. */
export function allTags(hosts: Host[]) {
  const tags = new Map<string, string>();

  for (const tag of hosts.flatMap((host) => host.tags)) {
    if (!tags.has(tag.toLowerCase())) {
      tags.set(tag.toLowerCase(), tag);
    }
  }

  return [...tags.values()].sort(byName.compare);
}
