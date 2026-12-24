import { useState } from 'react';

import CommandPalette from '@/app/_components/CommandPalette';
import QuitDialog from '@/app/_components/QuitDialog';
import TopBar from '@/app/_components/TopBar';
import SftpScreen from '@/domain/files/components/SftpScreen';
import TransferToasts from '@/domain/files/components/TransferToasts';
import { useTransfersListener } from '@/domain/files/queries/transfers';
import { usePortForwardingListener } from '@/domain/settings/queries/settings';
import TerminalLayer from '@/domain/ssh/components/TerminalLayer';
import { terminals } from '@/domain/ssh/hooks/terminals';
import { useConnectionsListener } from '@/domain/ssh/queries/connections';
import { usePortsListener } from '@/domain/ssh/queries/ports';
import { copyText, readClipboard } from '@/domain/vault/apis/keys';
import SecretResetBanner from '@/domain/vault/components/SecretResetBanner';
import VaultScreen from '@/domain/vault/components/VaultScreen';
import { useHostsListener } from '@/domain/vault/queries/hosts';
import call from '@/shared/api';
import TooltipLayer from '@/shared/components/TooltipLayer';
import ErrorAlert from '@/shared/components/error/ErrorAlert';
import useSettingsShortcut from '@/shared/hooks/useSettingsShortcut';
import useShortcuts from '@/shared/hooks/useShortcuts';
import { useStore } from '@/shared/store/rootStore';

import cx from 'classnames';

/** The pane with the keyboard, if a terminal tab is shown. */
function activePane() {
  const { tabs, activeTab, panes } = useStore.getState();
  const id = tabs.find((tab) => tab.id === activeTab)?.activePaneId;

  return id ? { id, hostId: panes[id].hostId, terminal: terminals.get(id) } : undefined;
}

export default function App() {
  // state
  const [isSearching, setIsSearching] = useState(false);

  // store
  const isVault = useStore((s) => s.activeTab === 'vault');
  const isSftp = useStore((s) => s.activeTab === 'sftp');
  const isUnreadable = useStore((s) => s.error?.code === 'SECRET_UNREADABLE');

  const { openTab, splitPane, closePane, detachPane, joinTab, focusStep, tabStep, toggleSidebar, toggleTools } =
    useStore.getState();

  // hooks
  useSettingsShortcut();
  useConnectionsListener();
  usePortsListener();
  usePortForwardingListener();
  useHostsListener();
  useTransfersListener();

  /** Leaves the key alone in the vault. */
  const inPane = (run: (pane: NonNullable<ReturnType<typeof activePane>>) => void) => () => {
    const pane = activePane();

    if (!pane) {
      return false;
    }

    run(pane);
  };

  useShortcuts({
    search: () => {
      if (!document.querySelector('dialog[open]')) {
        setIsSearching(true);
      }
    },
    clear: inPane(({ terminal }) => terminal?.clear()),
    copy: inPane(({ terminal }) => {
      const text = terminal?.selection();

      if (text) {
        void copyText(text);
      }
    }),
    paste: inPane(({ terminal }) => {
      void readClipboard().then((text) => terminal?.paste(text));
    }),
    duplicateTab: inPane(({ hostId }) => openTab(hostId)),
    nextTab: () => tabStep(1),
    prevTab: () => tabStep(-1),
    splitRight: inPane(({ id }) => splitPane(id, 'right')),
    splitDown: inPane(({ id }) => splitPane(id, 'bottom')),
    nextPane: inPane(() => focusStep(1)),
    prevPane: inPane(() => focusStep(-1)),
    detachPane: inPane(({ id }) => detachPane(id)),
    joinTab: inPane(() => joinTab()),
    toggleSidebar: () => (isVault ? toggleSidebar() : inPane(toggleTools)()),
    closePane: () => {
      const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
      const pane = activePane();

      if (dialog) {
        dialog.close();
      } else if (pane) {
        closePane(pane.id);
      } else {
        void call('hide_window');
      }
    },
  });

  return (
    <div className="flex h-full flex-col">
      <TopBar onSearch={() => setIsSearching(true)} />
      <div className="flex-none px-2">{isUnreadable ? <SecretResetBanner /> : <ErrorAlert />}</div>
      <main className="relative min-h-0 flex-1">
        <div className={cx('screen-fade absolute inset-0', !isVault && 'invisible opacity-0')}>
          <VaultScreen />
        </div>
        <div className={cx('screen-fade absolute inset-0', !isSftp && 'invisible opacity-0')}>
          <SftpScreen isVisible={isSftp} />
        </div>
        <TerminalLayer />
        <TransferToasts />
      </main>
      <QuitDialog />
      <TooltipLayer />
      {isSearching && <CommandPalette onClose={() => setIsSearching(false)} />}
    </div>
  );
}
