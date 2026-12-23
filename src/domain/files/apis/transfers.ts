import type { Choice, Direction, Transfer } from '@/domain/files/apis/transfers.dto';
import call from '@/shared/api';

export async function getTransfers() {
  return call<Transfer[]>('get_transfers');
}

/** `folder` is on the other side. */
export async function startTransfer(request: {
  hostId: string;
  direction: Direction;
  sources: string[];
  folder: string;
}) {
  return call<void>('start_transfer', request);
}

export async function answerTransfer(answer: { id: number; questionId: number; choice: Choice; forAll: boolean }) {
  return call<void>('answer_transfer', answer);
}

export async function cancelTransfer(id: number) {
  return call<void>('cancel_transfer', { id });
}

/** Only the files that failed. */
export async function retryTransfer(id: number) {
  return call<void>('retry_transfer', { id });
}

export async function clearTransfers() {
  return call<void>('clear_transfers');
}

export async function showInFinder(id: number) {
  return call<void>('show_in_finder', { id });
}
