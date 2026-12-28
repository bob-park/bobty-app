import type { Direction, Transfer, TransferStatus } from '@/domain/files/apis/transfers.dto';

/** One transfer that ended. */
export interface HistoryEntry extends Pick<
  Transfer,
  | 'hostId'
  | 'hostName'
  | 'name'
  | 'isFolder'
  | 'folder'
  | 'doneBytes'
  | 'totalBytes'
  | 'failedFiles'
  | 'skippedFiles'
  | 'skippedLinks'
  | 'localPath'
> {
  id: string;
  direction: Direction;
  /** `source` and `folder` are what `startTransfer` takes. */
  source: string;
  /** `folder` for people. */
  shownFolder: string;
  status: Extract<TransferStatus, 'done' | 'failed' | 'cancelled'>;
  /** An `AppError` code, of the first failure. */
  code?: string;
  /** Unix milliseconds. */
  endedAt: number;
}
