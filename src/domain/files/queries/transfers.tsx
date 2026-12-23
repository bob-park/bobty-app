import { useEffect } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  answerTransfer,
  cancelTransfer,
  clearTransfers,
  getTransfers,
  retryTransfer,
  showInFinder,
  startTransfer,
} from '@/domain/files/apis/transfers';
import type { Transfer } from '@/domain/files/apis/transfers.dto';
import { filesQueryKey } from '@/domain/files/queries/files';
import type { AppError } from '@/shared/api/common.dto';
import { isOver } from '@/utils/transfers';

import { listen } from '@tauri-apps/api/event';

const TRANSFERS_QUERY_KEY = ['files', 'transfers'];
const EMPTY: Transfer[] = [];

export function useTransfers() {
  const { data } = useQuery<Transfer[]>({ queryKey: TRANSFERS_QUERY_KEY, queryFn: getTransfers });

  return { transfers: data ?? EMPTY };
}

export function useTransferStart() {
  const { mutate } = useMutation<void, AppError, Parameters<typeof startTransfer>[0]>({
    mutationKey: ['files', 'startTransfer'],
    mutationFn: startTransfer,
  });

  return { startTransfer: mutate };
}

function useAction<V = void>(name: string, mutationFn: (variables: V) => Promise<void>) {
  return useMutation<void, AppError, V>({ mutationKey: ['files', name], mutationFn }).mutate;
}

/** The result arrives as an event, like every change of a transfer. */
export function useTransferActions() {
  return {
    answer: useAction('answerTransfer', answerTransfer),
    cancel: useAction('cancelTransfer', cancelTransfer),
    retry: useAction('retryTransfer', retryTransfer),
    clear: useAction('clearTransfers', clearTransfers),
    reveal: useAction('showInFinder', showInFinder),
  };
}

/** Keeps `useTransfers` current, and the folders that finished transfers changed. Mount once. */
export function useTransfersListener() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const unlisten = listen<Transfer[]>('files://transfers', ({ payload }) => {
      const before = queryClient.getQueryData<Transfer[]>(TRANSFERS_QUERY_KEY) ?? EMPTY;
      const wasOver = new Set(before.filter(isOver).map((t) => t.id));
      const ended = payload.filter((t) => isOver(t) && !wasOver.has(t.id));

      queryClient.setQueryData(TRANSFERS_QUERY_KEY, payload);

      for (const side of new Set(ended.map((t) => (t.direction === 'upload' ? t.hostId : undefined)))) {
        void queryClient.invalidateQueries({ queryKey: filesQueryKey(side) });
      }
    });

    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [queryClient]);
}
