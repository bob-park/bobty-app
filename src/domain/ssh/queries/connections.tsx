import { useEffect } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { getConnections } from '@/domain/ssh/apis/connections';
import type { ConnectionInfo } from '@/domain/ssh/apis/connections.dto';

import { listen } from '@tauri-apps/api/event';

const CONNECTIONS_QUERY_KEY = ['ssh', 'connections'];
const EMPTY: ConnectionInfo[] = [];

export function useConnections() {
  const { data } = useQuery<ConnectionInfo[]>({
    queryKey: CONNECTIONS_QUERY_KEY,
    queryFn: getConnections,
  });

  return { connections: data ?? EMPTY };
}

/** Keeps `useConnections` current. Mount once. */
export function useConnectionsListener() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const unlisten = listen<ConnectionInfo[]>('ssh://connections', ({ payload }) =>
      queryClient.setQueryData(CONNECTIONS_QUERY_KEY, payload),
    );

    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [queryClient]);
}
