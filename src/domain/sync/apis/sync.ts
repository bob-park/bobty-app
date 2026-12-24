import type { SyncStatus, VaultCounts } from '@/domain/sync/apis/sync.dto';
import call from '@/shared/api';

export async function getSyncStatus() {
  return call<SyncStatus>('get_sync_status');
}

/** When the account's sync file was last changed; null when there is none. */
export async function lookForVault(token: string) {
  return call<string | null>('look_for_vault', { token });
}

/** Without a token, the stored one is used. */
export async function unlockVault(input: { token?: string; passphrase: string }) {
  return call<VaultCounts>('unlock_vault', input);
}

export async function importVault() {
  return call<SyncStatus>('import_vault');
}

export async function startSync(input: { token?: string; passphrase: string }) {
  return call<SyncStatus>('start_sync', input);
}

export async function syncNow() {
  return call<SyncStatus>('sync_now');
}

export async function setSyncEnabled(enabled: boolean) {
  return call<SyncStatus>('set_sync_enabled', { enabled });
}

export async function changeSyncToken(token: string) {
  return call<SyncStatus>('change_sync_token', { token });
}

export async function changeSyncPassphrase(passphrase: string) {
  return call<SyncStatus>('change_sync_passphrase', { passphrase });
}

export async function disconnectSync() {
  return call<SyncStatus>('disconnect_sync');
}

export async function openTokenPage() {
  return call<void>('open_token_page');
}

export async function openGistPage() {
  return call<void>('open_gist_page');
}
