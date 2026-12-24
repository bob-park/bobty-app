import { usePortForwarding, usePortForwardingUpdate } from '@/domain/settings/queries/settings';
import Switch from '@/shared/components/settings/Switch';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

export default function PortForwardingSwitch() {
  // hooks
  const { t } = useI18n();

  // queries
  const { portForwarding } = usePortForwarding();
  const { updatePortForwarding, isLoading } = usePortForwardingUpdate();

  return (
    <Switch
      ariaLabel={t.settings.portForwarding}
      checked={portForwarding}
      disabled={isLoading}
      onChange={updatePortForwarding}
    />
  );
}
