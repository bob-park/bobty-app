import { useQuery } from '@tanstack/react-query';

import { deleteSnippet, getSnippets, saveSnippet } from '@/domain/vault/apis/snippets';
import type { Snippet } from '@/domain/vault/apis/snippets.dto';
import useVaultMutation from '@/domain/vault/queries/useVaultMutation';
import type { QueryMutationHandle } from '@/shared/queries';

const EMPTY: Snippet[] = [];

export function useSnippets() {
  const { data, isLoading } = useQuery<Snippet[]>({
    queryKey: ['vault', 'snippets'],
    queryFn: getSnippets,
  });

  return { snippets: data ?? EMPTY, isLoading };
}

export function useSnippetSave(handle: QueryMutationHandle<Snippet> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'saveSnippet', mutationFn: saveSnippet, ...handle });

  return { saveSnippet: mutate, isLoading: isPending };
}

export function useSnippetDelete(handle: QueryMutationHandle<void> = {}) {
  const { mutate, isPending } = useVaultMutation({ name: 'deleteSnippet', mutationFn: deleteSnippet, ...handle });

  return { deleteSnippet: mutate, isLoading: isPending };
}
