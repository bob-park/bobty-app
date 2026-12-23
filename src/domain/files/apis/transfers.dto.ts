export type Direction = 'upload' | 'download';

export type TransferStatus = 'waiting' | 'scanning' | 'running' | 'done' | 'failed' | 'cancelled';

/** Something only the user can decide during a transfer. */
export type TransferQuestion =
  | {
      kind: 'exists';
      id: number;
      path: string;
      sourceSize: number;
      sourceModified?: number;
      targetSize: number;
      targetModified?: number;
      /** False when one is a folder and the other a file. */
      canReplace: boolean;
    }
  | { kind: 'unsafe'; id: number; path: string };

export type Choice = 'replace' | 'skip' | 'rename' | 'direct';

/** One file or folder on its way. */
export interface Transfer {
  id: number;
  hostId: string;
  hostName: string;
  direction: Direction;
  name: string;
  isFolder: boolean;
  folder: string;
  status: TransferStatus;
  doneBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
  doneFiles: number;
  totalFiles: number;
  skippedLinks: number;
  skippedFiles: number;
  failedFiles: number;
  /** The first 50. `code` is an `AppError` code. */
  failures: { path: string; code: string }[];
  question?: TransferQuestion;
  /** Where a download arrived. */
  localPath?: string;
}
