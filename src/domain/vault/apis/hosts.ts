import type { Host, HostInput } from '@/domain/vault/apis/hosts.dto';
import call from '@/shared/api';

export async function getHosts() {
  return call<Host[]>('get_hosts');
}

export async function saveHost(input: HostInput) {
  return call<Host>('save_host', { input });
}

/** Keep the answer in the component that shows it: not in a query, not in the store. */
export async function revealPassword(id: string) {
  return call<string | null>('reveal_password', { id });
}

export async function duplicateHost({ id, name }: { id: string; name: string }) {
  return call<Host>('duplicate_host', { id, name });
}

export async function deleteHost(id: string) {
  return call<void>('delete_host', { id });
}

export async function resetSecrets() {
  return call<void>('reset_secrets');
}
