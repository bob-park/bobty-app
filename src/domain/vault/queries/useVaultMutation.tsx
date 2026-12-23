import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { AppError } from '@/shared/api/common.dto';
import type { QueryMutationHandle } from '@/shared/queries';

interface VaultMutation<T, V> extends QueryMutationHandle<T> {
  name: string;
  mutationFn: (variables: V) => Promise<T>;
  /** The form shows the error, not `ErrorAlert`. */
  inlineError?: boolean;
}

/** Reloads the vault lists after a change. They refer to each other and are all small. */
export default function useVaultMutation<T, V>({
  name,
  mutationFn,
  inlineError,
  onSuccess,
  onError,
}: VaultMutation<T, V>) {
  const queryClient = useQueryClient();

  return useMutation<T, AppError, V>({
    mutationKey: ['vault', name],
    mutationFn,
    meta: { inlineError },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['vault'] });

      onSuccess?.(data);
    },
    onError: (err) => {
      onError?.(err);
    },
  });
}
