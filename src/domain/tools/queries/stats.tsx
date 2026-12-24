import { useQuery, useQueryClient } from '@tanstack/react-query';

import { getStats } from '@/domain/tools/apis/stats';
import type { Stats } from '@/domain/tools/apis/stats.dto';
import type { AppError } from '@/shared/api/common.dto';
import { addSample } from '@/utils/stats';

/** The samples of the last minutes, for as long as something shows them. The panel and the status line share them. */
export function useStats(sessionId: number | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['tools', 'stats', sessionId];
  const { data, error, refetch } = useQuery<Stats[], AppError>({
    queryKey,
    queryFn: async () => {
      const next = await getStats(sessionId!);

      return addSample(queryClient.getQueryData<Stats[]>(queryKey) ?? [], next);
    },
    enabled: sessionId !== undefined,
    // It won't become a Linux server.
    refetchInterval: ({ state }) => (state.error?.code === 'NOT_LINUX' ? false : 3000),
    retry: false,
    staleTime: 0,
  });

  return { samples: data, error, refetch };
}
