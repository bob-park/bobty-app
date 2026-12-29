import type { Group } from '@/domain/vault/apis/groups.dto';
import call from '@/shared/api';

export async function getGroups() {
  return call<Group[]>('get_groups');
}

export async function saveGroup({ id, name, parentId }: { id?: string; name: string; parentId?: string }) {
  return call<Group>('save_group', { id, name, parentId });
}

export async function duplicateGroup({ id, name }: { id: string; name: string }) {
  return call<Group>('duplicate_group', { id, name });
}

export async function deleteGroup(id: string) {
  return call<void>('delete_group', { id });
}
