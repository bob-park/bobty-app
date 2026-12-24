import type { Group } from '@/domain/vault/apis/groups.dto';
import call from '@/shared/api';

export async function getGroups() {
  return call<Group[]>('get_groups');
}

export async function saveGroup({ id, name }: { id?: string; name: string }) {
  return call<Group>('save_group', { id, name });
}

export async function deleteGroup(id: string) {
  return call<void>('delete_group', { id });
}
