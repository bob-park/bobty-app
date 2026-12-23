import type { KnownHost } from '@/domain/vault/apis/knownHosts.dto';
import call from '@/shared/api';

export async function getKnownHosts() {
  return call<KnownHost[]>('get_known_hosts');
}

export async function deleteKnownHost(id: string) {
  return call<void>('delete_known_host', { id });
}
