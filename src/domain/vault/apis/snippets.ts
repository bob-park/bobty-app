import type { Snippet } from '@/domain/vault/apis/snippets.dto';
import call from '@/shared/api';

export async function getSnippets() {
  return call<Snippet[]>('get_snippets');
}

export async function saveSnippet({ id, name, command }: { id?: string; name: string; command: string }) {
  return call<Snippet>('save_snippet', { id, name, command });
}

export async function deleteSnippet(id: string) {
  return call<void>('delete_snippet', { id });
}
