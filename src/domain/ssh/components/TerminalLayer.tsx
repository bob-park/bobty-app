import SplitDivider from '@/domain/ssh/components/SplitDivider';
import StatusBar from '@/domain/ssh/components/StatusBar';
import TerminalPane from '@/domain/ssh/components/TerminalPane';
import { useHosts } from '@/domain/vault/queries/hosts';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { dividers, paneRects } from '@/utils/splitTree';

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

  // hooks
  const { t } = useI18n();

  // queries
  const { hosts } = useHosts();

  // handle
  const shown = tabs.find((tab) => tab.id === activeTab);
  const placed = tabs
    .flatMap((tab) => Object.entries(paneRects(tab.layout)).map(([paneId, rect]) => ({ tab, paneId, rect })))
    .sort((a, b) => (a.paneId < b.paneId ? -1 : 1));

  return (
    <div className={cx('screen-fade absolute inset-0 flex flex-col', !shown && 'invisible opacity-0')}>
      <div className="relative mx-1 min-h-0 flex-1">
        {placed.map(({ tab, paneId, rect }) => (
          <TerminalPane
            key={paneId}
            paneId={paneId}
            name={hosts.find((h) => h.id === panes[paneId].hostId)?.name ?? t.terminal.deletedHost}
            rect={rect}
            isVisible={tab === shown}
            isActive={tab.activePaneId === paneId}
            isAlone={tab.layout.type === 'pane'}
          />
        ))}
        {shown && dividers(shown.layout).map((divider) => <SplitDivider key={divider.id} {...divider} />)}
      </div>
      <StatusBar hostId={shown && panes[shown.activePaneId].hostId} />
    </div>
  );
}
