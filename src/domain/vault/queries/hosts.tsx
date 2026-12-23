import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { deleteHost, duplicateHost, getHosts, resetSecrets, saveHost } from '@/domain/vault/apis/hosts';
import type { Host, HostInput } from '@/domain/vault/apis/hosts.dto';
import type { AppError } from '@/shared/api/common.dto';
import type { QueryMutationHandle } from '@/shared/queries';

const HOSTS_QUERY_KEY = ['vault', 'hosts'];
const NO_HOSTS: Host[] = [];

export function useHosts() {
  const { data, isLoading } = useQuery<Host[]>({
    queryKey: HOSTS_QUERY_KEY,
    queryFn: getHosts,
  });

  return { hosts: data ?? NO_HOSTS, isLoading };
}

export function useHostSave({ onSuccess, onError }: QueryMutationHandle<Host> = {}) {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<Host, AppError, HostInput>({
    mutationKey: [...HOSTS_QUERY_KEY, 'save'],
    mutationFn: saveHost,
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: HOSTS_QUERY_KEY });

      onSuccess?.(data);
    },
    onError: (err) => {
      onError?.(err);
    },
  });

  return { saveHost: mutate, isLoading: isPending };
}

export function useHostDuplicate({ onSuccess, onError }: QueryMutationHandle<Host> = {}) {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<Host, AppError, { id: string; name: string }>({
    mutationKey: [...HOSTS_QUERY_KEY, 'duplicate'],
    mutationFn: duplicateHost,
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: HOSTS_QUERY_KEY });

      onSuccess?.(data);
    },
    onError: (err) => {
      onError?.(err);
    },
  });

  return { duplicateHost: mutate, isLoading: isPending };
}

export function useHostDelete({ onSuccess, onError }: QueryMutationHandle<void> = {}) {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<void, AppError, string>({
    mutationKey: [...HOSTS_QUERY_KEY, 'delete'],
    mutationFn: deleteHost,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: HOSTS_QUERY_KEY });

      onSuccess?.();
    },
    onError: (err) => {
      onError?.(err);
    },
  });

  return { deleteHost: mutate, isLoading: isPending };
}

export function useSecretsReset({ onSuccess, onError }: QueryMutationHandle<void> = {}) {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<void, AppError>({
    mutationKey: ['vault', 'resetSecrets'],
    mutationFn: resetSecrets,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vault'] });

      onSuccess?.();
    },
    onError: (err) => {
      onError?.(err);
    },
  });

  return { resetSecrets: mutate, isLoading: isPending };
}
