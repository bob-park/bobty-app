import { usePortForwarding } from '@/domain/settings/queries/settings';
import { usePorts } from '@/domain/ssh/queries/ports';
import DockerPanel from '@/domain/tools/components/DockerPanel';
import FilesPanel from '@/domain/tools/components/FilesPanel';
import PortsPanel from '@/domain/tools/components/PortsPanel';
import ProcessPanel from '@/domain/tools/components/ProcessPanel';
import SnippetsPanel from '@/domain/tools/components/SnippetsPanel';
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
  pane: Pane;
  /** Of the pane's server. Missing while it isn't connected. */
  sessionId?: number;
}

const PANELS: Record<Tool, { icon: IconName; Panel: React.ComponentType<ToolPanelProps> }> = {
  files: { icon: 'folder', Panel: FilesPanel },
  ports: { icon: 'ports', Panel: PortsPanel },
  stats: { icon: 'pulse', Panel: StatsPanel },
  docker: { icon: 'box', Panel: DockerPanel },
  processes: { icon: 'cpu', Panel: ProcessPanel },
  snippets: { icon: 'code', Panel: SnippetsPanel },
};

/** Follows the server of the active pane in the shown tab. */
export default function ToolSidebar({ pane, sessionId }: ToolPanelProps) {
  // store
  const width = useStore((s) => s.toolsWidth);
  const setToolsWidth = useStore((s) => s.setToolsWidth);
  const chosen = useStore((s) => s.tool);
  const showTool = useStore((s) => s.showTool);

  // hooks
  const { t } = useI18n();

  // queries
  const { portForwarding } = usePortForwarding();
  const { ports } = usePorts(pane.hostId);

  // handle
  const tools = TOOLS.filter((name) => portForwarding || name !== 'ports');
  const tool = tools.includes(chosen) ? chosen : 'stats';
  const { Panel } = PANELS[tool];
  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const to = stepOption(tools.length, tools.indexOf(tool), e.key);

    if (to !== undefined) {
      e.preventDefault();
      showTool(tools[to]);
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
          {tools.map((name) => (
            <div key={name} className="relative">
              <IconButton
                icon={PANELS[name].icon}
                label={t.tools[name]}
                aria-current={name === tool ? 'page' : undefined}
                tabIndex={name === tool ? 0 : -1}
                className={cx(name === tool && 'bg-accent-subtle')}
                onClick={() => showTool(name)}
              />
              {name === 'ports' && ports.length > 0 && (
                <span
                  aria-hidden
                  className="bg-primary text-primary-content pointer-events-none absolute -top-0.5 -right-1 min-w-4 rounded-full px-1 text-center text-[10px] leading-4 font-semibold tabular-nums"
                >
                  {ports.length}
                </span>
              )}
            </div>
          ))}
        </nav>
        {/* The key: nothing of one session may show under another. */}
        <Panel key={`${tool} ${pane.hostId} ${sessionId}`} pane={pane} sessionId={sessionId} />
      </div>
    </aside>
  );
}
