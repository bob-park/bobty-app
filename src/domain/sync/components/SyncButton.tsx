import { useSyncStatus } from '@/domain/sync/queries/sync';
import call from '@/shared/api';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { describeSync } from '@/utils/syncStatus';

/** In the title bar while this device is connected. Opens the sync tab of the settings. */
export default function SyncButton() {
  // hooks
  const { t } = useI18n();

  // queries
  const { status } = useSyncStatus();

  if (!status || status.state === 'off') {
    return null;
  }

  // handle
  const isOff = status.state === 'paused' || status.state === 'offline';
  // Without "2 min ago": nothing here counts the minutes.
  const { title, detail } =
    status.state === 'synced'
      ? { title: t.sync.title, detail: t.sync.upToDate }
      : describeSync(status, 0, t.sync, t.errors);

  return (
    <span className="relative flex-none">
      <IconButton
        icon={isOff ? 'cloudOff' : 'cloud'}
        label={`${title}: ${detail}`}
        className={status.state === 'syncing' ? 'motion-safe:animate-pulse' : undefined}
        onClick={() => call('open_settings', { tab: 'sync' })}
      />
      {status.state === 'stopped' && (
        <span
          aria-hidden="true"
          className="bg-warning text-warning-content pointer-events-none absolute -top-0.5 -right-0.5 grid size-4 place-items-center rounded-full text-[11px] font-semibold"
        >
          !
        </span>
      )}
    </span>
  );
}
