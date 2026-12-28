import { useTransfers } from '@/domain/files/queries/transfers';
import StatusDot from '@/domain/ssh/components/StatusDot';
import usePaneDrag from '@/domain/ssh/hooks/usePaneDrag';
import SyncButton from '@/domain/sync/components/SyncButton';
import UpdateButton from '@/domain/updater/components/UpdateButton';
import { useHosts } from '@/domain/vault/queries/hosts';
import call from '@/shared/api';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { isMac } from '@/utils/platform';
import { badge } from '@/utils/transfers';
import type { Tab } from '@/utils/workspace';

import cx from 'classnames';

const TAB = 'flex h-7.5 cursor-pointer items-center gap-2 rounded-lg px-3 whitespace-nowrap';

function TabButton({ tab }: { tab: Tab }) {
  // store
  const isActive = useStore((s) => s.activeTab === tab.id);
  const pane = useStore((s) => s.panes[tab.activePaneId]);
  const showTab = useStore((s) => s.showTab);
  const closeTab = useStore((s) => s.closeTab);

  // hooks
  const { t } = useI18n();
  const { handlePointerDown } = usePaneDrag({ kind: 'tab', id: tab.id });

  // queries
  const { hosts } = useHosts();

  // handle
  const name = hosts.find((h) => h.id === pane.hostId)?.name ?? t.terminal.deletedHost;

  return (
    <div
      data-hover
      className={cx(
        'flex max-w-52 min-w-24 items-center rounded-lg',
        isActive ? 'bg-accent-subtle font-semibold' : 'hover:bg-subtle',
      )}
      onPointerDown={handlePointerDown}
    >
      <button
        type="button"
        aria-current={isActive ? 'page' : undefined}
        className={cx(TAB, 'min-w-0 flex-1 pr-1')}
        title={name}
        onClick={() => showTab(tab.id)}
      >
        <StatusDot status={pane.status} />
        <span className="truncate">{name}</span>
      </button>
      <button
        type="button"
        data-no-drag
        aria-label={t.main.closeTab(name)}
        className="text-muted hover:text-base-content mr-1 grid size-6 flex-none cursor-pointer place-items-center rounded-md"
        onClick={() => closeTab(tab.id)}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

/** Title bar of the main window: Vault, SFTP, one tab per connection, and the split buttons. */
export default function TopBar({ onSearch }: { onSearch: () => void }) {
  // store
  const activeTab = useStore((s) => s.activeTab);
  const tabs = useStore((s) => s.tabs);
  const showTab = useStore((s) => s.showTab);
  const splitPane = useStore((s) => s.splitPane);
  const isSidebarOpen = useStore((s) => s.isSidebarOpen);
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const isToolsOpen = useStore((s) => s.isToolsOpen);
  const toggleTools = useStore((s) => s.toggleTools);
  const isHistoryOpen = useStore((s) => s.isHistoryOpen);
  const toggleHistory = useStore((s) => s.toggleHistory);
  const isDropTarget = useStore((s) => !!s.drag?.over?.topBar);

  // hooks
  const { t } = useI18n();

  // queries
  const { transfers } = useTransfers();

  // handle
  const { running, asking } = badge(transfers);
  const active = tabs.find((tab) => tab.id === activeTab);

  return (
    <header
      data-tauri-drag-region
      data-top-bar
      className={cx(
        'flex h-11 flex-none items-center gap-1.5 pr-2.5',
        isMac ? 'pl-22' : 'pl-2.5',
        isDropTarget && 'bg-primary/20',
      )}
    >
      <nav className="flex min-w-0 items-center gap-1.5" aria-label={t.main.tabs}>
        <button
          type="button"
          aria-current={activeTab === 'vault' ? 'page' : undefined}
          className={cx(TAB, activeTab === 'vault' ? 'bg-accent-subtle font-semibold' : 'hover:bg-subtle')}
          onClick={() => showTab('vault')}
        >
          <Icon name="server" />
          {t.main.vault}
        </button>
        <button
          type="button"
          aria-current={activeTab === 'sftp' ? 'page' : undefined}
          className={cx(TAB, activeTab === 'sftp' ? 'bg-accent-subtle font-semibold' : 'hover:bg-subtle')}
          onClick={() => showTab('sftp')}
        >
          <Icon name="folder" />
          {t.main.sftp}
          {running > 0 && (
            <span
              className="bg-primary text-primary-content rounded-md px-1.5 text-[11px] leading-4.5"
              title={t.files.runningTransfers(running)}
            >
              {running}
            </span>
          )}
          {asking && (
            <span
              role="img"
              aria-label={t.files.asking}
              title={t.files.asking}
              className="bg-warning text-warning-content rounded-md px-1.5 text-[11px] leading-4.5 font-semibold"
            >
              !
            </span>
          )}
        </button>
        {tabs.length > 0 && <span className="bg-base-300 mx-1 h-4.5 w-px flex-none" />}
        <div className="flex min-w-0 [scrollbar-width:none] gap-1.5 overflow-x-auto">
          {tabs.map((tab) => (
            <TabButton key={tab.id} tab={tab} />
          ))}
        </div>
      </nav>
      <IconButton icon="plus" label={t.main.search} onClick={onSearch} />
      <span data-tauri-drag-region className="h-full min-w-6 flex-1" />
      <UpdateButton />
      <SyncButton />
      {activeTab === 'vault' && (
        <IconButton
          icon="sidebar"
          label={isSidebarOpen ? t.main.hideSidebar : t.main.showSidebar}
          onClick={toggleSidebar}
        />
      )}
      {activeTab === 'sftp' && (
        <IconButton
          icon="history"
          label={isHistoryOpen ? t.files.hideHistory : t.files.showHistory}
          aria-expanded={isHistoryOpen}
          className={cx(isHistoryOpen && 'bg-accent-subtle')}
          onClick={toggleHistory}
        />
      )}
      {active && (
        <>
          <IconButton
            icon="splitRight"
            label={t.main.splitRight}
            onClick={() => splitPane(active.activePaneId, 'right')}
          />
          <IconButton
            icon="splitDown"
            label={t.main.splitDown}
            onClick={() => splitPane(active.activePaneId, 'bottom')}
          />
          <IconButton
            icon="tools"
            label={isToolsOpen ? t.main.hideSidebar : t.main.showSidebar}
            onClick={toggleTools}
          />
        </>
      )}
      <IconButton icon="gear" label={t.settings.title} onClick={() => call('open_settings')} />
    </header>
  );
}
