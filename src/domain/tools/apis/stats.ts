import type { Stats } from '@/domain/tools/apis/stats.dto';
import call from '@/shared/api';

export async function getStats(sessionId: number) {
  return call<Stats>('get_stats', { sessionId });
}
