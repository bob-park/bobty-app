import { useEffect, useState } from 'react';

import Alerts from '@/app/_components/Alerts';
import AutostartSwitch from '@/app/settings/_components/AutostartSwitch';
import NotificationRow from '@/app/settings/_components/NotificationRow';
import PortForwardingSwitch from '@/app/settings/_components/PortForwardingSwitch';
import ShortcutSection from '@/app/settings/_components/ShortcutSection';
import Tabs, { type SettingsTab } from '@/app/settings/_components/Tabs';
import SyncSection from '@/domain/sync/components/SyncSection';
import UpdateSection from '@/domain/updater/components/UpdateSection';
import call from '@/shared/api';
import TooltipLayer from '@/shared/components/TooltipLayer';
import LanguageSwitcher from '@/shared/components/i18n/LanguageSwitcher';
import SettingRow from '@/shared/components/settings/SettingRow';
import SettingSection from '@/shared/components/settings/SettingSection';
import ThemeSwitcher from '@/shared/components/theme/ThemeSwitcher';
import useShortcuts from '@/shared/hooks/useShortcuts';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

import { listen } from '@tauri-apps/api/event';

export default function SettingsApp() {
  // state
  const [tab, setTab] = useState<SettingsTab>('general');
  /** Counts the openings: a form starts empty each time. */
  const [opened, setOpened] = useState(0);

  // hooks
  const { t } = useI18n();

  useShortcuts({ closePane: () => call('hide_window') });

  // useEffect
  useEffect(() => {
    // The window is hidden, not destroyed, on close, so it starts over then and at every open.
    const unlisten = listen<SettingsTab | null>('settings://opened', (e) => {
      setTab(e.payload ?? 'general');
      setOpened((n) => n + 1);
    });

    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  return (
    <main className="flex h-full flex-col">
      <Tabs value={tab} onChange={setTab} />
      <div
        className="flex-1 overflow-y-auto px-7 py-4"
        id="settings-panel"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
      >
        <Alerts />
        {tab === 'general' && (
          <SettingSection>
            <SettingRow label={t.settings.theme}>
              <ThemeSwitcher />
            </SettingRow>
            <SettingRow label={t.settings.language}>
              <LanguageSwitcher />
            </SettingRow>
            <SettingRow label={t.settings.launchAtLogin}>
              <AutostartSwitch />
            </SettingRow>
            <SettingRow label={t.settings.portForwarding} hint={t.settings.portForwardingHint}>
              <PortForwardingSwitch />
            </SettingRow>
            <NotificationRow />
          </SettingSection>
        )}
        {tab === 'sync' && <SyncSection key={opened} onShowUpdates={() => setTab('updates')} />}
        {tab === 'shortcuts' && <ShortcutSection />}
        {tab === 'updates' && (
          <SettingSection>
            <UpdateSection />
          </SettingSection>
        )}
      </div>
      <TooltipLayer />
    </main>
  );
}
