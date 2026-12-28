import { useEffect } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { clearTransferHistory, getTransferHistory, showHistoryInFinder } from '@/domain/files/apis/history';
import type { HistoryEntry } from '@/domain/files/apis/history.dto';
import type { AppError } from '@/shared/api/common.dto';

import { listen } from '@tauri-apps/api/event';

const HISTORY_QUERY_KEY = ['files', 'history'];

export function useTransferHistory() {
  const { data, error } = useQuery<HistoryEntry[], AppError>({
    queryKey: HISTORY_QUERY_KEY,
    queryFn: getTransferHistory,
  });

  return { history: data, error };
}

export function useHistoryActions() {
  const queryClient = useQueryClient();
  const { mutate: clear } = useMutation<void, AppError>({
    mutationKey: ['files', 'clearHistory'],
    mutationFn: clearTransferHistory,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY }),
  });
  const { mutate: reveal } = useMutation<void, AppError, string>({
    mutationKey: ['files', 'showHistoryInFinder'],
    mutationFn: showHistoryInFinder,
  });

  return { clear, reveal };
}

/** Keeps `useTransferHistory` current. Mount once. */
export function useHistoryListener() {
  const queryClient = useQueryClient();

  useEffect(() => {
    let timer: number | undefined;
    const unlisten = listen('files://history', () => {
      // Hundreds of small files can end within a second. The list is read once for all of them.
      timer ??= window.setTimeout(() => {
        timer = undefined;
        void queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY });
      }, 200);
    });

    return () => {
      window.clearTimeout(timer);
      void unlisten.then((fn) => fn());
    };
  }, [queryClient]);
}
