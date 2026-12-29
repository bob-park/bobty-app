import { useQuery } from '@tanstack/react-query';

import { deleteGroup, duplicateGroup, getGroups, saveGroup } from '@/domain/vault/apis/groups';
import type { Group } from '@/domain/vault/apis/groups.dto';
import useVaultMutation from '@/domain/vault/queries/useVaultMutation';
import type { QueryMutationHandle } from '@/shared/queries';

const EMPTY: Group[] = [];

export function useGroups() {
  const { data, isLoading } = useQuery<Group[]>({
    queryKey: ['vault', 'groups'],
    queryFn: getGroups,
  });

  return { groups: data ?? EMPTY, isLoading };
}

export function useGroupSave(handle: QueryMutationHandle<Group> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'saveGroup', mutationFn: saveGroup, ...handle });

  return { saveGroup: mutate, isLoading: isPending };
}

export function useGroupDuplicate(handle: QueryMutationHandle<Group> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'duplicateGroup', mutationFn: duplicateGroup, ...handle });

  return { duplicateGroup: mutate, isLoading: isPending };
}

export function useGroupDelete(handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'deleteGroup', mutationFn: deleteGroup, ...handle });

  return { deleteGroup: mutate, isLoading: isPending };
}
