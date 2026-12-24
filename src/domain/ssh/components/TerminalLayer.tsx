import SplitDivider from '@/domain/ssh/components/SplitDivider';
import StatusBar from '@/domain/ssh/components/StatusBar';
import TerminalPane from '@/domain/ssh/components/TerminalPane';
import ToolSidebar from '@/domain/tools/components/ToolSidebar';
import { useHosts } from '@/domain/vault/queries/hosts';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { dividers, paneRects } from '@/utils/splitTree';
import { toolSession } from '@/utils/workspace';

import cx from 'classnames';

/**
 * Every pane of every tab in one flat, stable list, placed by its rectangle. A split or a move only
 * changes the rectangle, so React never remounts a running terminal.
 */
export default function TerminalLayer() {
  // store
  const activeTab = useStore((s) => s.activeTab);
  const tabs = useStore((s) => s.tabs);
  const panes = useStore((s) => s.panes);
  const isToolsOpen = useStore((s) => s.isToolsOpen);

  // hooks
  const { t } = useI18n();

  // queries
  const { hosts } = useHosts();

  // handle
  const shown = tabs.find((tab) => tab.id === activeTab);
  const active = shown && panes[shown.activePaneId];
  const session = active && toolSession(panes, active);
  const placed = tabs
    .flatMap((tab) => Object.entries(paneRects(tab.layout)).map(([paneId, rect]) => ({ tab, paneId, rect })))
    .sort((a, b) => (a.paneId < b.paneId ? -1 : 1));

  return (
    <div className={cx('screen-fade absolute inset-0 flex flex-col', !shown && 'invisible opacity-0')}>
      <div className="mx-1 flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          {placed.map(({ tab, paneId, rect }) => (
            <TerminalPane
              key={paneId}
              paneId={paneId}
              name={
                panes[paneId].task?.name ??
                hosts.find((h) => h.id === panes[paneId].hostId)?.name ??
                t.terminal.deletedHost
              }
              rect={rect}
              isVisible={tab === shown}
              isActive={tab.activePaneId === paneId}
              isAlone={tab.layout.type === 'pane'}
            />
          ))}
          {shown && dividers(shown.layout).map((divider) => <SplitDivider key={divider.id} {...divider} />)}
        </div>
        {active && isToolsOpen && <ToolSidebar pane={active} sessionId={session} />}
      </div>
      <StatusBar hostId={active?.hostId} sessionId={session} />
    </div>
  );
}
