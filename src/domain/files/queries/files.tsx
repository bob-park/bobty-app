import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  createFolder,
  createRemoteFile,
  deleteRemote,
  findFolder,
  listFolder,
  renameFile,
} from '@/domain/files/apis/files';
import type { Folder } from '@/domain/files/apis/files.dto';
import type { AppError } from '@/shared/api/common.dto';
import type { QueryMutationHandle } from '@/shared/queries';

/** Every folder of one side; `undefined` is this computer. */
export const filesQueryKey = (hostId?: string) => ['files', 'list', hostId ?? 'local'];

export function useFolder(hostId: string | undefined, path: string | undefined, enabled: boolean) {
  const { data, error, isFetching, refetch } = useQuery<Folder, AppError>({
    queryKey: [...filesQueryKey(hostId), path ?? null],
    queryFn: async () => listFolder(hostId, path),
    enabled,
    // Other programs change files, too.
    staleTime: 0,
    retry: false,
  });

  return { folder: data, error: error ?? undefined, isLoading: isFetching, refetch };
}

export function useFolderFind(hostId: string | undefined, { onSuccess }: QueryMutationHandle<string>) {
  const { mutate, isPending, error, reset } = useMutation<string, AppError, { folder: string; text: string }>({
    mutationKey: ['files', 'findFolder'],
    mutationFn: async (typed) => findFolder({ hostId, ...typed }),
    meta: { inlineError: true },
    onSuccess: (path) => onSuccess?.(path),
  });

  return { findFolder: mutate, isLoading: isPending, error: error ?? undefined, reset };
}

interface FileMutation<V> extends QueryMutationHandle<void> {
  name: string;
  hostId?: string;
  mutationFn: (variables: V) => Promise<void>;
  /** The dialog shows the error, not `ErrorAlert`. */
  inlineError?: boolean;
}

function useFileMutation<V>({ name, hostId, mutationFn, inlineError, onSuccess, onError }: FileMutation<V>) {
  const queryClient = useQueryClient();

  return useMutation<void, AppError, V>({
    mutationKey: ['files', name],
    mutationFn,
    meta: { inlineError },
    onSuccess: () => onSuccess?.(),
    onError: (err) => onError?.(err),
    // Also after an error: some of it may have happened.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: filesQueryKey(hostId) });
    },
  });
}

export function useRemoteFileCreate(hostId: string, handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useFileMutation({
    name: 'createFile',
    hostId,
    mutationFn: async (to: { folder: string; name: string }) => createRemoteFile({ hostId, ...to }),
    inlineError: true,
    ...handle,
  });

  return { createFile: mutate, isLoading: isPending };
}

export function useFolderCreate(hostId: string | undefined, handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useFileMutation({
    name: 'createFolder',
    hostId,
    mutationFn: async (to: { folder: string; name: string }) => createFolder({ hostId, ...to }),
    inlineError: true,
    ...handle,
  });

  return { createFolder: mutate, isLoading: isPending };
}

export function useFileRename(hostId: string | undefined, handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useFileMutation({
    name: 'rename',
    hostId,
    mutationFn: async (to: { path: string; name: string }) => renameFile({ hostId, ...to }),
    inlineError: true,
    ...handle,
  });

  return { renameFile: mutate, isLoading: isPending };
}

export function useRemoteDelete(hostId: string, handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useFileMutation({
    name: 'delete',
    hostId,
    mutationFn: async (paths: string[]) => deleteRemote({ hostId, paths }),
    inlineError: true,
    ...handle,
  });

  return { deleteRemote: mutate, isLoading: isPending };
}
