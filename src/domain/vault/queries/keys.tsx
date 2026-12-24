import { useMutation, useQuery } from '@tanstack/react-query';

import {
  checkKeyUpdate,
  deleteKey,
  exportKey,
  generateKey,
  getKeys,
  importKey,
  updateKey,
} from '@/domain/vault/apis/keys';
import type { Key, KeyUpdate } from '@/domain/vault/apis/keys.dto';
import useVaultMutation from '@/domain/vault/queries/useVaultMutation';
import type { AppError } from '@/shared/api/common.dto';
import type { QueryMutationHandle } from '@/shared/queries';

const EMPTY: Key[] = [];

export function useKeys() {
  const { data, isLoading, isFetching } = useQuery<Key[]>({
    queryKey: ['vault', 'keys'],
    queryFn: getKeys,
  });

  return { keys: data ?? EMPTY, isLoading, isFetching };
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

export function useKeyUpdate(handle: QueryMutationHandle<Key> = {}) {
  const { mutate, isPending } = useVaultMutation({
    name: 'updateKey',
    mutationFn: updateKey,
    inlineError: true,
    secret: true,
    ...handle,
  });

  return { updateKey: mutate, isLoading: isPending };
}

/** Changes nothing, so no list reloads. Like `updateKey`, the secret is dropped once settled. */
export function useKeyUpdateCheck({ onSuccess, onError }: QueryMutationHandle<boolean> = {}) {
  const { mutate, isPending, reset } = useMutation<boolean, AppError, KeyUpdate>({
    mutationKey: ['vault', 'checkKeyUpdate'],
    mutationFn: checkKeyUpdate,
    meta: { inlineError: true },
    gcTime: 0,
    onSuccess: (data) => onSuccess?.(data),
    onError: (err) => onError?.(err),
    onSettled: (): void => reset(),
  });

  return { checkKeyUpdate: mutate, isLoading: isPending };
}

/** Errors go to `ErrorAlert`. */
export function useKeyExport({ onSuccess, onError }: QueryMutationHandle<boolean> = {}) {
  const { mutate, isPending } = useMutation<boolean, AppError, string>({
    mutationKey: ['vault', 'exportKey'],
    mutationFn: exportKey,
    onSuccess: (data) => onSuccess?.(data),
    onError: (err) => onError?.(err),
  });

  return { exportKey: mutate, isLoading: isPending };
}

export function useKeyDelete(handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'deleteKey', mutationFn: deleteKey, ...handle });

  return { deleteKey: mutate, isLoading: isPending };
}
