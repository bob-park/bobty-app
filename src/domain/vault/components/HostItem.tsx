import type { Host } from '@/domain/vault/apis/hosts.dto';
import HostIcon from '@/domain/vault/components/HostIcon';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

import cx from 'classnames';

export interface HostItemProps {
  host: Host;
  /** Its path. Given when hosts of several folders are listed together. */
  folder?: string;
  /** Only while connected. */
  connection?: { latencyMs?: number };
  selected: boolean;
  /** While a copy of it follows the pointer. */
  isDragged: boolean;
  onConnect: () => void;
  onOpenFiles: () => void;
  onEdit: () => void;
  onMove: () => void;
  onDelete: () => void;
}

function Tags({ host, folder }: Pick<HostItemProps, 'host' | 'folder'>) {
  return (
    <>
      {folder && (
        <span className="text-muted flex min-w-0 items-center gap-1 text-[11px]">
          <Icon name="folder" />
          <span className="truncate">{folder}</span>
        </span>
      )}
      {host.tags.map((tag) => (
        <span
          key={tag}
          title={tag}
          className="border-base-300 text-muted max-w-32 truncate rounded-md border px-1.5 text-[11px] leading-4.5"
        >
          {tag}
        </span>
      ))}
    </>
  );
}

function Latency({ connection }: Pick<HostItemProps, 'connection'>) {
  // hooks
  const { t } = useI18n();

  return (
    connection && (
      <span className="text-muted flex flex-none items-center gap-1.5 text-xs tabular-nums">
        {connection.latencyMs !== undefined && t.vault.latency(connection.latencyMs)}
        <span role="img" aria-label={t.vault.connected} className="bg-success size-1.75 rounded-full" />
      </span>
    )
  );
}

/** One host. A double-click anywhere on it connects; edit and delete are separate buttons on top of it. */
export default function HostItem({
  view,
  host,
  folder,
  connection,
  selected,
  isDragged,
  onConnect,
  onOpenFiles,
  onEdit,
  onMove,
  onDelete,
}: HostItemProps & { view: 'grid' | 'list' }) {
  // hooks
  const { t } = useI18n();

  const connect = (
    <button
      type="button"
      aria-label={t.vault.connectTo(host.name)}
      // It lies on top of the texts, which may be cut off.
      title={[host.name, `${host.username}@${host.address}`, folder, host.tags.join(', ')].filter(Boolean).join('\n')}
      className="absolute inset-0 cursor-pointer rounded-[inherit] focus-visible:-outline-offset-2"
      // A click of the mouse never has 0 here: Enter and Space connect at once.
      onClick={(e) => e.detail === 0 && onConnect()}
      onDoubleClick={onConnect}
    />
  );
  const actions = (
    <div data-no-drag className="relative flex">
      <IconButton icon="trash" label={t.vault.deleteItem(host.name)} onClick={onDelete} />
      <IconButton icon="edit" label={t.vault.editItem(host.name)} onClick={onEdit} />
      <IconButton icon="right" label={t.vault.moveItem(host.name)} onClick={onMove} />
      <IconButton icon="folder" label={t.vault.openFiles(host.name)} onClick={onOpenFiles} />
    </div>
  );
  const state = [selected && 'outline-primary outline-2 -outline-offset-2', isDragged && 'opacity-50'];

  if (view === 'list') {
    return (
      <li
        data-hover
        data-move-host={host.id}
        className={cx(
          // Muted text is too faint on the hover color of the dark theme.
          'border-divider hover:bg-subtle relative flex items-center gap-3 border-b px-3 py-1.5 last:border-b-0 hover:[--vee-muted:var(--color-base-content)]',
          state,
        )}
      >
        {connect}
        <span className="text-muted">
          <HostIcon os={host.os} />
        </span>
        <b className="w-32 flex-none truncate font-semibold" title={host.name}>
          {host.name}
        </b>
        <span className="text-muted min-w-0 flex-1 truncate font-mono text-xs">
          {host.username}@{host.address}
        </span>
        <span className="hidden max-w-[35%] items-center gap-1 overflow-hidden @lg:flex">
          <Tags host={host} folder={folder} />
        </span>
        <Latency connection={connection} />
        {actions}
      </li>
    );
  }

  return (
    <li
      data-hover
      data-move-host={host.id}
      className={cx(
        'border-divider bg-base-200 hover:border-base-300 hover:shadow-lift relative h-28 overflow-hidden rounded-[14px] border p-3 hover:-translate-y-0.5',
        state,
      )}
    >
      {connect}
      <div className="flex items-center gap-2.5">
        <span className="bg-subtle grid size-8.5 flex-none place-items-center rounded-[10px]">
          <HostIcon os={host.os} />
        </span>
        <div className="min-w-0 flex-1">
          <b className="block truncate font-semibold" title={host.name}>
            {host.name}
          </b>
          <span className="flex h-4.75 items-center gap-1 overflow-hidden">
            <Tags host={host} folder={folder} />
          </span>
        </div>
        <Latency connection={connection} />
      </div>
      {/* The address strip leaves room for the four buttons, also on a narrow card. */}
      <div className="absolute bottom-2 left-2">{actions}</div>
      <span className="bg-card pointer-events-none absolute right-0 bottom-0 w-[62%] max-w-[calc(100%-8.5rem)] truncate rounded-tl-[10px] px-3 py-2 text-center font-mono text-[11px]">
        {host.username}@{host.address}
      </span>
    </li>
  );
}
