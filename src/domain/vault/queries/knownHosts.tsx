import { useQuery } from '@tanstack/react-query';

import { deleteKnownHost, getKnownHosts } from '@/domain/vault/apis/knownHosts';
import type { KnownHost } from '@/domain/vault/apis/knownHosts.dto';
import useVaultMutation from '@/domain/vault/queries/useVaultMutation';
import type { QueryMutationHandle } from '@/shared/queries';

const EMPTY: KnownHost[] = [];

export function useKnownHosts() {
  const { data, isLoading } = useQuery<KnownHost[]>({
    queryKey: ['vault', 'knownHosts'],
    queryFn: getKnownHosts,
  });

  return { knownHosts: data ?? EMPTY, isLoading };
}

export function useKnownHostDelete(handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'deleteKnownHost', mutationFn: deleteKnownHost, ...handle });

  return { deleteKnownHost: mutate, isLoading: isPending };
}
