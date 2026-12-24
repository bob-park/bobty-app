import { useEffect } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { deleteHost, duplicateHost, getHosts, resetSecrets, saveHost } from '@/domain/vault/apis/hosts';
import type { Host } from '@/domain/vault/apis/hosts.dto';
import useVaultMutation from '@/domain/vault/queries/useVaultMutation';
import type { QueryMutationHandle } from '@/shared/queries';

import { listen } from '@tauri-apps/api/event';

const EMPTY: Host[] = [];

export function useHosts() {
  const { data, isLoading } = useQuery<Host[]>({
    queryKey: ['vault', 'hosts'],
    queryFn: getHosts,
  });

  return { hosts: data ?? EMPTY, isLoading };
}

/** A login tells which system a server runs, and a sync can change everything. Mount once. */
export function useVaultListener() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const unlisten = [
      listen('vault://hosts', () => queryClient.invalidateQueries({ queryKey: ['vault', 'hosts'] })),
      listen('sync://applied', () => queryClient.invalidateQueries({ queryKey: ['vault'] })),
    ];

    return () => {
      void Promise.all(unlisten).then((stops) => stops.forEach((stop) => stop()));
    };
  }, [queryClient]);
}

export function useHostSave(handle: QueryMutationHandle<Host> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'saveHost', mutationFn: saveHost, ...handle });

  return { saveHost: mutate, isLoading: isPending };
}

export function useHostDuplicate(handle: QueryMutationHandle<Host> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'duplicateHost', mutationFn: duplicateHost, ...handle });

  return { duplicateHost: mutate, isLoading: isPending };
}

export function useHostDelete(handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'deleteHost', mutationFn: deleteHost, ...handle });

  return { deleteHost: mutate, isLoading: isPending };
}

export function useSecretsReset(handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'resetSecrets', mutationFn: resetSecrets, ...handle });

  return { resetSecrets: mutate, isLoading: isPending };
}
