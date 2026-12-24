import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { AppError } from '@/shared/api/common.dto';
import type { QueryMutationHandle } from '@/shared/queries';

interface VaultMutation<T, V> extends QueryMutationHandle<T> {
  name: string;
  mutationFn: (variables: V) => Promise<T>;
  /** The form shows the error, not `ErrorAlert`. */
  inlineError?: boolean;
  /** The variables hold a secret: drop the mutation from the cache once it settles. */
  secret?: boolean;
}

/** Reloads the vault lists after a change. They refer to each other and are all small. */
export default function useVaultMutation<T, V>({
  name,
  mutationFn,
  inlineError,
  secret,
  onSuccess,
  onError,
}: VaultMutation<T, V>) {
  const queryClient = useQueryClient();

  const mutation = useMutation<T, AppError, V>({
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
    // Runs after `onSuccess`/`onError`, so the form already has the result.
    ...(secret && { gcTime: 0, onSettled: (): void => mutation.reset() }),
  });

  return mutation;
}
