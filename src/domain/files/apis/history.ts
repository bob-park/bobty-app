import type { HistoryEntry } from '@/domain/files/apis/history.dto';
import call from '@/shared/api';

/** The newest first. */
export async function getTransferHistory() {
  return call<HistoryEntry[]>('get_transfer_history');
}

export async function clearTransferHistory() {
  return call<void>('clear_transfer_history');
}

export async function showHistoryInFinder(id: string) {
  return call<void>('show_history_in_finder', { id });
}
