import StatsPanel from '@/domain/tools/components/StatsPanel';
import { TOOLS_WIDTH } from '@/domain/tools/store/slice';
import type { Tool } from '@/domain/tools/store/tools.state';
import { TOOLS } from '@/domain/tools/store/tools.state';
import SidebarDivider from '@/shared/components/SidebarDivider';
import type { IconName } from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { stepOption } from '@/utils/listbox';
import type { Pane } from '@/utils/workspace';

import cx from 'classnames';

export interface ToolPanelProps {
  hostId: string;
  /** Only while the pane is connected. */
  sessionId?: number;
}

const PANELS: Record<Tool, { icon: IconName; Panel: React.ComponentType<ToolPanelProps> }> = {
  stats: { icon: 'pulse', Panel: StatsPanel },
};

/** Follows the active pane of the shown tab. */
export default function ToolSidebar({ pane }: { pane: Pane }) {
  // store
  const width = useStore((s) => s.toolsWidth);
  const setToolsWidth = useStore((s) => s.setToolsWidth);
  const tool = useStore((s) => s.tool);
  const showTool = useStore((s) => s.showTool);

  // hooks
  const { t } = useI18n();

  // handle
  const { Panel } = PANELS[tool];
  const sessionId = pane.status === 'connected' ? pane.sessionId : undefined;
  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const to = stepOption(TOOLS.length, TOOLS.indexOf(tool), e.key);

    if (to !== undefined) {
      e.preventDefault();
      showTool(TOOLS[to]);
      e.currentTarget.querySelectorAll('button')[to].focus();
    }
  };

  return (
    <aside aria-label={t.tools.title} className="enter-right relative my-1 mr-1 ml-1 flex-none" style={{ width }}>
      <SidebarDivider
        edge="left"
        width={width}
        limits={TOOLS_WIDTH}
        label={t.main.resizeSidebar}
        onChange={setToolsWidth}
      />
      <div className="bg-card flex h-full overflow-hidden rounded-xl">
        <nav
          aria-label={t.tools.title}
          className="border-divider flex w-11 flex-none flex-col items-center gap-1 border-r py-1.75"
          onKeyDown={handleKeyDown}
        >
          {TOOLS.map((name) => (
            <IconButton
              key={name}
              icon={PANELS[name].icon}
              label={t.tools[name]}
              aria-current={name === tool ? 'page' : undefined}
              tabIndex={name === tool ? 0 : -1}
              className={cx(name === tool && 'bg-accent-subtle')}
              onClick={() => showTool(name)}
            />
          ))}
        </nav>
        {/* The key: nothing of one session may show under another. */}
        <Panel key={`${tool} ${pane.id} ${sessionId}`} hostId={pane.hostId} sessionId={sessionId} />
      </div>
    </aside>
  );
}
