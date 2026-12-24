import { useQuery, useQueryClient } from '@tanstack/react-query';

import { getProcesses } from '@/domain/tools/apis/processes';
import type { Processes } from '@/domain/tools/apis/processes.dto';
import type { AppError } from '@/shared/api/common.dto';
import type { ProcessRow } from '@/utils/processes';
import { usage } from '@/utils/processes';

interface Sampled {
  last: Processes;
  rows: ProcessRow[];
}

export function useProcesses(sessionId?: number) {
  const queryClient = useQueryClient();
  const queryKey = ['tools', 'processes', sessionId];
  const { data, error, refetch } = useQuery<Sampled, AppError>({
    queryKey,
    queryFn: async () => {
      const last = await getProcesses(sessionId!);

      return { last, rows: usage(queryClient.getQueryData<Sampled>(queryKey)?.last, last) };
    },
    enabled: sessionId !== undefined,
    refetchInterval: ({ state }) => (state.error?.code === 'NOT_LINUX' ? false : 3000),
    retry: false,
    staleTime: 0,
  });

  return { rows: data?.rows, error, refetch };
}
