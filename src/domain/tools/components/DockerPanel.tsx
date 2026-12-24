import { useState } from 'react';

import type { DockerAction, DockerItem, DockerKind } from '@/domain/tools/apis/docker.dto';
import { DOCKER_KINDS } from '@/domain/tools/apis/docker.dto';
import ToolPanel from '@/domain/tools/components/ToolPanel';
import type { ToolPanelProps } from '@/domain/tools/components/ToolSidebar';
import { useDocker, useDockerAction } from '@/domain/tools/queries/docker';
import { useHosts } from '@/domain/vault/queries/hosts';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import type { IconName } from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import Segmented from '@/shared/components/settings/Segmented';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import type { PaneTask } from '@/utils/workspace';
import { isEdited } from '@/utils/workspace';

import cx from 'classnames';

const FIXED_NETWORKS = ['bridge', 'host', 'none'];

export default function DockerPanel({ pane, sessionId }: ToolPanelProps) {
  // state
  const [kind, setKind] = useState<DockerKind>('containers');

  // store
  const splitPane = useStore((s) => s.splitPane);

  // hooks
  const { t } = useI18n();

  // queries
  const { items, error, refetch } = useDocker(sessionId, kind);
  const { hosts } = useHosts();

  // handle
  const host = hosts.find((h) => h.id === pane.hostId);
  const server = host?.name ?? t.terminal.deletedHost;
  const running = items?.filter((i) => i.state === 'running').length ?? 0;

  return (
    <ToolPanel
      title={t.tools.docker}
      actions={
        kind === 'containers' &&
        items && <span className="text-muted pr-1.5 text-xs">{t.tools.running(running, items.length)}</span>
      }
      toolbar={
        <div className="flex-none px-3 py-2">
          <Segmented
            ariaLabel={t.tools.docker}
            value={kind}
            options={DOCKER_KINDS.map((value) => ({ value, label: t.tools[value] }))}
            onChange={setKind}
          />
        </div>
      }
      isConnected={sessionId !== undefined}
      error={error}
      onRetry={refetch}
    >
      {items && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {items.length === 0 && (
            <p role="status" className="text-muted px-4 py-5 text-center">
              {t.tools.dockerEmpty}
            </p>
          )}
          <ul>
            {items.map((item) => (
              <DockerRow
                // An image may be listed twice with one id.
                key={`${item.id} ${item.name}`}
                item={item}
                kind={kind}
                server={server}
                sessionId={sessionId!}
                isEdited={isEdited(pane, host)}
                onOpen={(task) => splitPane(pane.id, 'bottom', { kind: task, id: item.id, name: item.name })}
              />
            ))}
          </ul>
        </div>
      )}
    </ToolPanel>
  );
}

interface DockerRowProps {
  item: DockerItem;
  kind: DockerKind;
  server: string;
  sessionId: number;
  /** A new pane would reach another server. */
  isEdited: boolean;
  onOpen: (task: PaneTask['kind']) => void;
}

function DockerRow({ item, kind, server, sessionId, isEdited, onOpen }: DockerRowProps) {
  // state
  const [isRemoving, setIsRemoving] = useState(false);

  // hooks
  const { t } = useI18n();

  // queries
  const { run, isLoading } = useDockerAction();

  // handle
  const { id, name, detail, state, status, ports } = item;
  const isContainer = kind === 'containers';
  const isUp = state === 'running' || state === 'paused' || state === 'restarting';
  const states: Record<string, string> = t.tools.states;
  const button = (icon: IconName, label: string, action: DockerAction) => (
    <IconButton
      icon={icon}
      label={`${label}: ${name}`}
      tip={label}
      disabled={isLoading}
      onClick={() => run({ sessionId, action, id })}
    />
  );

  // Docker made these networks and doesn't let them go.
  const removeButton = !(kind === 'networks' && FIXED_NETWORKS.includes(name)) && (
    <IconButton
      icon="trash"
      label={`${t.common.delete}: ${name}`}
      tip={isUp ? t.tools.stopFirst : t.common.delete}
      className="text-error"
      disabled={isLoading || isUp}
      onClick={() => setIsRemoving(true)}
    />
  );

  return (
    <li className="border-divider border-b px-3.5 py-2.5" aria-busy={isLoading}>
      <div className="flex items-center gap-2">
        {isContainer && (
          <span
            className={cx('size-1.75 flex-none rounded-full', state === 'running' ? 'bg-success' : 'bg-base-300')}
          />
        )}
        <span className="min-w-0 flex-1 truncate font-semibold" data-tip={name}>
          {name}
        </span>
        {isContainer && (
          <span className="text-muted flex-none text-xs" data-tip={status}>
            {isLoading ? t.tools.working : (states[state] ?? state)}
          </span>
        )}
        {!isContainer && removeButton}
      </div>
      <div className={cx('text-muted flex items-center gap-2 text-xs', isContainer && 'pl-3.75')}>
        <span className="min-w-0 truncate" data-tip={detail}>
          {detail}
        </span>
        {ports.map((port) => (
          <span key={port} className="bg-subtle text-base-content rounded-lg px-1.75 font-mono">
            {port}
          </span>
        ))}
      </div>
      {isContainer && (
        <div className="-mb-1 flex items-center pl-2">
          {!isUp && button('play', t.tools.start, { type: 'start' })}
          {state === 'paused' && button('play', t.tools.unpause, { type: 'unpause' })}
          {isUp && button('stop', t.tools.stop, { type: 'stop' })}
          {isUp && button('redo', t.tools.restart, { type: 'restart' })}
          {state === 'running' && button('pause', t.tools.pause, { type: 'pause' })}
          <IconButton
            icon="log"
            label={`${t.tools.logs}: ${name}`}
            tip={isEdited ? t.tools.serverEdited : t.tools.logs}
            disabled={isEdited}
            onClick={() => onOpen('dockerLogs')}
          />
          {state === 'running' && (
            <IconButton
              icon="terminal"
              label={`${t.tools.shell}: ${name}`}
              tip={isEdited ? t.tools.serverEdited : t.tools.shell}
              disabled={isEdited}
              onClick={() => onOpen('dockerShell')}
            />
          )}
          <span className="flex-1" />
          {removeButton}
        </div>
      )}
      {isRemoving && (
        <ConfirmDialog
          title={t.tools.removeTitle(name)}
          confirmLabel={t.common.delete}
          icon="trash"
          danger
          onConfirm={() => {
            setIsRemoving(false);
            run({ sessionId, action: { type: 'remove', kind }, id });
          }}
          onClose={() => setIsRemoving(false)}
        >
          <p>{t.tools.removeBody(server)}</p>
        </ConfirmDialog>
      )}
    </li>
  );
}
