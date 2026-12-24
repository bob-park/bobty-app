import { useEffect } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { addPort, getPorts, openPort, removePort } from '@/domain/ssh/apis/ports';
import type { PortInfo } from '@/domain/ssh/apis/ports.dto';
import type { AppError } from '@/shared/api/common.dto';
import type { QueryMutationHandle } from '@/shared/queries';
import type { Pane } from '@/utils/workspace';

import { listen } from '@tauri-apps/api/event';

const PORTS_QUERY_KEY = ['ssh', 'ports'];
const EMPTY: PortInfo[] = [];

/** Of the server a pane is on. */
export function usePorts(pane?: Pane) {
  const { data } = useQuery<PortInfo[]>({
    queryKey: PORTS_QUERY_KEY,
    queryFn: getPorts,
  });

  return { ports: data?.filter((p) => p.hostId === pane?.hostId && p.server === pane.server) ?? EMPTY };
}

/** Keeps `usePorts` current. Mount once. */
export function usePortsListener() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const unlisten = listen<PortInfo[]>('ssh://ports', ({ payload }) =>
      queryClient.setQueryData(PORTS_QUERY_KEY, payload),
    );

    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [queryClient]);
}

export function usePortAdd({ onSuccess }: QueryMutationHandle<void> = {}) {
  const { mutate, isPending, error, reset } = useMutation<void, AppError, Parameters<typeof addPort>[0]>({
    mutationKey: ['ssh', 'addPort'],
    mutationFn: addPort,
    meta: { inlineError: true },
    onSuccess: () => onSuccess?.(),
  });

  return { addPort: mutate, isLoading: isPending, error: error ?? undefined, reset };
}

export function usePortRemove() {
  const { mutate } = useMutation<void, AppError, number>({
    mutationKey: ['ssh', 'removePort'],
    mutationFn: removePort,
  });

  return { removePort: mutate };
}

export function usePortOpen() {
  const { mutate } = useMutation<void, AppError, number>({ mutationKey: ['ssh', 'openPort'], mutationFn: openPort });

  return { openPort: mutate };
}
