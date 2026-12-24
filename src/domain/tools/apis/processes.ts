import type { Processes } from '@/domain/tools/apis/processes.dto';
import call from '@/shared/api';

export async function getProcesses(sessionId: number) {
  return call<Processes>('get_processes', { sessionId });
}
