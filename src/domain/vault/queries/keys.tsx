import { useQuery } from '@tanstack/react-query';

import { deleteKey, generateKey, getKeys, importKey, renameKey } from '@/domain/vault/apis/keys';
import type { Key } from '@/domain/vault/apis/keys.dto';
import useVaultMutation from '@/domain/vault/queries/useVaultMutation';
import type { QueryMutationHandle } from '@/shared/queries';

const EMPTY: Key[] = [];

export function useKeys() {
  const { data, isLoading } = useQuery<Key[]>({
    queryKey: ['vault', 'keys'],
    queryFn: getKeys,
  });

  return { keys: data ?? EMPTY, isLoading };
}

export function useKeyImport(handle: QueryMutationHandle<Key> = {}) {
  const { mutate, isPending } = useVaultMutation({
    name: 'importKey',
    mutationFn: importKey,
    inlineError: true,
    ...handle,
  });

  return { importKey: mutate, isLoading: isPending };
}

export function useKeyGenerate(handle: QueryMutationHandle<Key> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'generateKey', mutationFn: generateKey, ...handle });

  return { generateKey: mutate, isLoading: isPending };
}

export function useKeyRename(handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'renameKey', mutationFn: renameKey, ...handle });

  return { renameKey: mutate, isLoading: isPending };
}

export function useKeyDelete(handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'deleteKey', mutationFn: deleteKey, ...handle });

  return { deleteKey: mutate, isLoading: isPending };
}
