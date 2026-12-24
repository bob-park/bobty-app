import type { Snippet, SnippetInput } from '@/domain/vault/apis/snippets.dto';
import call from '@/shared/api';

export async function getSnippets() {
  return call<Snippet[]>('get_snippets');
}

export async function saveSnippet(input: SnippetInput) {
  return call<Snippet>('save_snippet', { ...input });
}

export async function deleteSnippet(id: string) {
  return call<void>('delete_snippet', { id });
}
