import type { Group } from '@/domain/vault/apis/groups.dto';
import type { Host } from '@/domain/vault/apis/hosts.dto';
import Menu from '@/shared/components/Menu';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

import cx from 'classnames';

interface MoreButtonProps {
  /** Of the item. */
  name: string;
  className?: string;
  tabIndex?: number;
  onMenu: (anchor: HTMLElement) => void;
}

/** Opens the same menu as a right-click on the item, which finds this button by `data-more`. */
export function MoreButton({ name, className, tabIndex, onMenu }: MoreButtonProps) {
  // hooks
  const { t } = useI18n();

  return (
    <IconButton
      icon="more"
      label={t.vault.menuOf(name)}
      data-more
      data-no-drag
      aria-haspopup="menu"
      aria-expanded={false}
      tabIndex={tabIndex}
      className={cx('aria-expanded:bg-subtle', className)}
      onClick={(e) => {
        // The row around it would open the folder.
        e.stopPropagation();
        onMenu(e.currentTarget);
      }}
    />
  );
}

interface MenuPlace {
  anchor: HTMLElement;
  at: { x: number; y: number };
  onClose: () => void;
}

interface HostMenuProps extends MenuPlace {
  host: Host;
  onConnect: () => void;
  onOpenFiles: () => void;
  onDuplicate: () => void;
  onEdit: () => void;
  onMove: () => void;
  onCopyAddress: () => void;
  onDelete: () => void;
}

export function HostMenu({
  host,
  onConnect,
  onOpenFiles,
  onDuplicate,
  onEdit,
  onMove,
  onCopyAddress,
  onDelete,
  ...place
}: HostMenuProps) {
  // hooks
  const { t } = useI18n();

  return (
    <Menu
      {...place}
      title={host.name}
      subtitle={`${host.username}@${host.address}`}
      mono
      quick={[
        { icon: 'terminal', label: t.vault.connect, onPick: onConnect },
        { icon: 'folder', label: t.vault.sftp, onPick: onOpenFiles },
        { icon: 'copy', label: t.vault.duplicate, onPick: onDuplicate },
      ]}
      groups={[
        [
          { icon: 'edit', label: t.vault.edit, onPick: onEdit },
          { icon: 'right', label: t.vault.move, onPick: onMove },
          { icon: 'globe', label: t.vault.copyAddress, onPick: onCopyAddress },
        ],
        [{ icon: 'trash', label: t.common.delete, danger: true, onPick: onDelete }],
      ]}
    />
  );
}

interface FolderMenuProps extends MenuPlace {
  folder: Group;
  onOpen: () => void;
  onAddServer: () => void;
  onDuplicate: () => void;
  onNewFolder: () => void;
  onRename: () => void;
  onMove: () => void;
  onDelete: () => void;
}

export function FolderMenu({
  folder,
  onOpen,
  onAddServer,
  onDuplicate,
  onNewFolder,
  onRename,
  onMove,
  onDelete,
  ...place
}: FolderMenuProps) {
  // hooks
  const { t } = useI18n();

  return (
    <Menu
      {...place}
      title={folder.name}
      subtitle={t.vault.folder}
      quick={[
        { icon: 'folder', label: t.vault.openFolder, onPick: onOpen },
        { icon: 'plus', label: t.vault.addServer, onPick: onAddServer },
        { icon: 'copy', label: t.vault.duplicate, onPick: onDuplicate },
      ]}
      groups={[
        [{ icon: 'newFolder', label: t.vault.newFolder, onPick: onNewFolder }],
        [
          { icon: 'edit', label: t.vault.rename, onPick: onRename },
          { icon: 'right', label: t.vault.move, onPick: onMove },
        ],
        [{ icon: 'trash', label: t.common.delete, danger: true, onPick: onDelete }],
      ]}
    />
  );
}
