import TopBar from '@/app/_components/TopBar';
import TerminalLayer from '@/domain/ssh/components/TerminalLayer';
import { useConnectionsListener } from '@/domain/ssh/queries/connections';
import SecretResetBanner from '@/domain/vault/components/SecretResetBanner';
import VaultScreen from '@/domain/vault/components/VaultScreen';
import ErrorAlert from '@/shared/components/error/ErrorAlert';
import useSettingsShortcut from '@/shared/hooks/useSettingsShortcut';
import { useStore } from '@/shared/store/rootStore';

import cx from 'classnames';

export default function App() {
  // store
  const isVault = useStore((s) => s.activeTab === 'vault');
  const isUnreadable = useStore((s) => s.error?.code === 'SECRET_UNREADABLE');

  // hooks
  useSettingsShortcut();
  useConnectionsListener();

  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <div className="flex-none px-2">{isUnreadable ? <SecretResetBanner /> : <ErrorAlert />}</div>
      <main className="relative min-h-0 flex-1">
        <div className={cx('absolute inset-0', !isVault && 'invisible')}>
          <VaultScreen />
        </div>
        <TerminalLayer />
      </main>
    </div>
  );
}
