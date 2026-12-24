import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { getDocker, runDocker } from '@/domain/tools/apis/docker';
import type { DockerItem, DockerKind } from '@/domain/tools/apis/docker.dto';
import type { AppError } from '@/shared/api/common.dto';

export function useDocker(sessionId: number | undefined, kind: DockerKind) {
  const { data, error, refetch } = useQuery<DockerItem[], AppError>({
    queryKey: ['tools', 'docker', sessionId, kind],
    queryFn: () => getDocker(sessionId!, kind),
    enabled: sessionId !== undefined,
    refetchInterval: ({ state }) => (state.error?.code === 'DOCKER_MISSING' ? false : 5000),
    retry: false,
    staleTime: 0,
  });

  return { items: data, error, refetch };
}

export function useDockerAction() {
  const queryClient = useQueryClient();
  const { mutate, isPending } = useMutation({
    mutationFn: runDocker,
    // Also after a failure: the list may be what was wrong. The row waits for the new list.
    onSettled: (_data, _error, { sessionId }) =>
      queryClient.invalidateQueries({ queryKey: ['tools', 'docker', sessionId] }),
  });

  return { run: mutate, isLoading: isPending };
}
