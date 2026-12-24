/** Mirrors `SyncStatus` in src-tauri/src/domain/sync/engine.rs. `at` is the last sync that worked. */
export type SyncStatus =
  | { state: 'off' }
  | { state: 'paused'; at: number | null }
  | { state: 'syncing' }
  | { state: 'synced'; at: number }
  | { state: 'offline'; at: number | null }
  | { state: 'stopped'; code: string; at: number | null };

export interface VaultCounts {
  hosts: number;
  groups: number;
  keys: number;
  snippets: number;
}
