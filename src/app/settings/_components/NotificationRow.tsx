import { useNotificationPermission, useNotificationPermissionRequest } from '@/domain/settings/queries/settings';
import Icon from '@/shared/components/icons/Icon';
import Button from '@/shared/components/settings/Button';
import SettingRow from '@/shared/components/settings/SettingRow';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

/** Nothing where the system doesn't ask for a permission. */
export default function NotificationRow() {
  // hooks
  const { t } = useI18n();

  // queries
  const { permission } = useNotificationPermission();
  const { requestPermission, isLoading } = useNotificationPermissionRequest();

  if (!permission) {
    return null;
  }

  return (
    <SettingRow
      label={t.settings.notifications}
      hint={permission === 'denied' ? t.settings.notificationsDenied : t.settings.notificationsHint}
    >
      <div role="status">
        {permission === 'granted' && (
          <span className="text-success flex items-center gap-1.5">
            <Icon name="check" />
            {t.settings.notificationsGranted}
          </span>
        )}
        {permission === 'unknown' && <span className="text-muted">{t.settings.notificationsUnknown}</span>}
      </div>
      {(permission === 'notAsked' || permission === 'denied') && (
        <Button className="flex-none" disabled={isLoading} onClick={() => requestPermission()}>
          {permission === 'denied' ? t.settings.openSystemSettings : t.settings.requestNotifications}
        </Button>
      )}
    </SettingRow>
  );
}
