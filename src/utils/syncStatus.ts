// Type-only imports: erased at runtime, so node --test needs no alias resolution.
import type { SyncStatus } from '@/domain/sync/apis/sync.dto';
import type { Dict } from '@/shared/i18n/en';

type Strings = Pick<
  Dict['sync'],
  | 'title'
  | 'stopped'
  | 'intro'
  | 'syncing'
  | 'offline'
  | 'paused'
  | 'synced'
  | 'justNow'
  | 'minutesAgo'
  | 'hoursAgo'
  | 'daysAgo'
>;

/** What the user can do about a stop: a form to open, or a place to go. */
export type SyncAction = 'unlock' | 'create' | 'token' | 'update' | 'gist';

const ACTIONS: Record<string, SyncAction> = {
  SYNC_PASSPHRASE_CHANGED: 'unlock',
  SYNC_PASSPHRASE_WRONG: 'unlock',
  SYNC_TOKEN_REJECTED: 'token',
  SYNC_TOKEN_SCOPE: 'token',
  SYNC_GONE: 'create',
  SYNC_TOO_NEW: 'update',
  SYNC_DAMAGED: 'gist',
};

/** Same as in src-tauri/src/domain/sync/envelope.rs. */
const MIN_PASSPHRASE = 12;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function ago(at: number, now: number, s: Pick<Strings, 'justNow' | 'minutesAgo' | 'hoursAgo' | 'daysAgo'>) {
  const passed = now - at;

  if (passed < MINUTE) {
    return s.justNow;
  }

  if (passed < HOUR) {
    return s.minutesAgo(Math.floor(passed / MINUTE));
  }

  return passed < DAY ? s.hoursAgo(Math.floor(passed / HOUR)) : s.daysAgo(Math.floor(passed / DAY));
}

export function describeSync(
  status: SyncStatus,
  now: number,
  s: Strings,
  errors: Record<string, string> & { UNKNOWN: string },
): { title: string; detail: string; action?: SyncAction } {
  switch (status.state) {
    case 'off':
      return { title: s.title, detail: s.intro };
    case 'paused':
      return { title: s.title, detail: s.paused };
    case 'syncing':
      return { title: s.title, detail: s.syncing };
    case 'synced':
      return { title: s.title, detail: s.synced(ago(status.at, now, s)) };
    case 'offline':
      return { title: s.title, detail: s.offline };
    case 'stopped':
      return { title: s.stopped, detail: errors[status.code] ?? errors.UNKNOWN, action: ACTIONS[status.code] };
  }
}

/** Counts letters as the app does when it makes the key, however they were typed. */
export function checkPassphrase(first: string, second: string): 'short' | 'different' | undefined {
  if ([...first.normalize('NFC')].length < MIN_PASSPHRASE) {
    return 'short';
  }

  return first.normalize('NFC') === second.normalize('NFC') ? undefined : 'different';
}
