import { useEffect } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  changeSyncPassphrase,
  changeSyncToken,
  disconnectSync,
  getSyncStatus,
  importVault,
  lookForVault,
  openGistPage,
  openTokenPage,
  setSyncEnabled,
  startSync,
  syncNow,
  unlockVault,
} from '@/domain/sync/apis/sync';
import type { SyncStatus, VaultCounts } from '@/domain/sync/apis/sync.dto';
import type { AppError } from '@/shared/api/common.dto';
import type { QueryMutationHandle } from '@/shared/queries';
import { useStore } from '@/shared/store/rootStore';

import { listen } from '@tauri-apps/api/event';

const STATUS = ['sync', 'status'];
/** The banner on top has the way out, which a form doesn't. */
const UNREADABLE = 'SECRET_UNREADABLE';

/** Kept up to date by the `sync://status` event. */
export function useSyncStatus() {
  const queryClient = useQueryClient();

  const { data } = useQuery<SyncStatus>({ queryKey: STATUS, queryFn: getSyncStatus });

  useEffect(() => {
    const unlisten = listen<SyncStatus>('sync://status', (e) => queryClient.setQueryData(STATUS, e.payload));

    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [queryClient]);

  // Not an error of an action, but it needs the same banner.
  useEffect(() => {
    if (data?.state === 'stopped' && data.code === UNREADABLE) {
      useStore.getState().showError({ code: data.code, message: '' });
    }
  }, [data]);

  return { status: data };
}

interface SyncMutation<T, V> extends QueryMutationHandle<T> {
  name: string;
  mutationFn: (variables: V) => Promise<T>;
  /** The form shows the error, not `ErrorAlert`. */
  inlineError?: boolean;
}

/** The status arrives as an event, so nothing has to be reloaded. A form's secrets aren't kept. */
function useSyncMutation<T, V>({ name, mutationFn, inlineError, onSuccess, onError }: SyncMutation<T, V>) {
  return useMutation<T, AppError, V>({
    mutationKey: ['sync', name],
    mutationFn,
    gcTime: 0,
    meta: { inlineError },
    onSuccess: (data) => onSuccess?.(data),
    onError: (err) => {
      if (err.code === UNREADABLE) {
        useStore.getState().showError(err);
      }

      onError?.(err);
    },
  });
}

export function useVaultLook(handle: QueryMutationHandle<string | null> = {}) {
  const { mutate, isPending } = useSyncMutation({
    name: 'look',
    mutationFn: lookForVault,
    inlineError: true,
    ...handle,
  });

  return { lookForVault: mutate, isLoading: isPending };
}

export function useVaultUnlock(handle: QueryMutationHandle<VaultCounts> = {}) {
  const { mutate, isPending } = useSyncMutation({
    name: 'unlock',
    mutationFn: unlockVault,
    inlineError: true,
    ...handle,
  });

  return { unlockVault: mutate, isLoading: isPending };
}

export function useVaultImport(handle: QueryMutationHandle<SyncStatus> = {}) {
  const { mutate, isPending } = useSyncMutation<SyncStatus, void>({
    name: 'import',
    mutationFn: importVault,
    inlineError: true,
    ...handle,
  });

  return { importVault: () => mutate(), isLoading: isPending };
}

export function useSyncStart(handle: QueryMutationHandle<SyncStatus> = {}) {
  const { mutate, isPending } = useSyncMutation({ name: 'start', mutationFn: startSync, inlineError: true, ...handle });

  return { startSync: mutate, isLoading: isPending };
}

export function useSyncNow() {
  const { mutate, isPending } = useSyncMutation<SyncStatus, void>({ name: 'now', mutationFn: syncNow });

  return { syncNow: () => mutate(), isLoading: isPending };
}

export function useSyncEnabledUpdate() {
  const { mutate } = useSyncMutation({ name: 'setEnabled', mutationFn: setSyncEnabled });

  return { updateSyncEnabled: mutate };
}

export function useSyncTokenUpdate(handle: QueryMutationHandle<SyncStatus> = {}) {
  const { mutate, isPending } = useSyncMutation({
    name: 'changeToken',
    mutationFn: changeSyncToken,
    inlineError: true,
    ...handle,
  });

  return { updateSyncToken: mutate, isLoading: isPending };
}

export function useSyncPassphraseUpdate(handle: QueryMutationHandle<SyncStatus> = {}) {
  const { mutate, isPending } = useSyncMutation({
    name: 'changePassphrase',
    mutationFn: changeSyncPassphrase,
    inlineError: true,
    ...handle,
  });

  return { updateSyncPassphrase: mutate, isLoading: isPending };
}

export function useSyncDisconnect(handle: QueryMutationHandle<SyncStatus> = {}) {
  const { mutate, isPending } = useSyncMutation<SyncStatus, void>({
    name: 'disconnect',
    mutationFn: disconnectSync,
    ...handle,
  });

  return { disconnectSync: () => mutate(), isLoading: isPending };
}

/** Opens GitHub in the browser: where tokens are made, or the user's Gists. */
export function useGitHubPage(page: 'token' | 'gists') {
  const { mutate } = useSyncMutation<void, void>({
    name: `open-${page}`,
    mutationFn: page === 'token' ? openTokenPage : openGistPage,
  });

  return { openPage: () => mutate() };
}
