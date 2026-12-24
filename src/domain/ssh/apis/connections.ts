import type { ConnectionInfo } from '@/domain/ssh/apis/connections.dto';
import call from '@/shared/api';

export async function getConnections() {
  return call<ConnectionInfo[]>('get_connections');
}
