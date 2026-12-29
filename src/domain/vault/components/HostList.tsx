import { Fragment, useState } from 'react';

import { useConnections } from '@/domain/ssh/queries/connections';
import type { Group } from '@/domain/vault/apis/groups.dto';
import type { Host } from '@/domain/vault/apis/hosts.dto';
import { FolderDeleteDialog, FolderNameDialog } from '@/domain/vault/components/FolderDialogs';
import FolderTree from '@/domain/vault/components/FolderTree';
import HostEditor from '@/domain/vault/components/HostEditor';
import HostItem from '@/domain/vault/components/HostItem';
import useEditor from '@/domain/vault/components/useEditor';
import useVaultMove from '@/domain/vault/hooks/useVaultMove';
import { useGroups } from '@/domain/vault/queries/groups';
import { useHostDelete, useHosts } from '@/domain/vault/queries/hosts';
import { FOLDER_TREE } from '@/domain/vault/store/slice';
import call from '@/shared/api';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import SidebarDivider from '@/shared/components/SidebarDivider';
import { FOCUS_RING } from '@/shared/components/form/Field';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import useStoredState from '@/shared/hooks/useStoredState';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { folderPath, folderPathName, folderTree, parseOpenFolders } from '@/utils/folderTree';
import { nameForCopy } from '@/utils/hostCopy';
import { allTags, visibleHosts } from '@/utils/hostList';

import cx from 'classnames';

const OPEN_FOLDERS = 'vault.openFolders';
const CARDS = 'grid grid-cols-[repeat(auto-fill,minmax(min(250px,100%),1fr))] gap-3';

type HostForm =
  | { kind: 'edit'; host: Host }
  /** `host` already has the name of the copy. */
  | { kind: 'copy'; host: Host }
  /** In this folder. A plain `'new'` goes to the open one, also when another is opened meanwhile. */
  | { kind: 'new'; folderId: string };

export default function HostList() {
  // state
  const [query, setQuery] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  /** The folder on the right. */
  const [openFolder, setOpenFolder] = useState<string>();
  /** The ones open in the tree. */
  const [openInTree, setOpenInTree] = useState(() => parseOpenFolders(localStorage.getItem(OPEN_FOLDERS) ?? ''));
  const [view, setView] = useStoredState('vault.view', ['grid', 'list']);
  const [sort, setSort] = useStoredState('vault.sort', ['name', 'added']);
  const [deleting, setDeleting] = useState<Host>();
  const [deletingFolder, setDeletingFolder] = useState<Group>();
  const [namingFolder, setNamingFolder] = useState<{ id?: string; name: string; parentId?: string }>();

  // store
  const openTab = useStore((s) => s.openTab);
  const openInSftp = useStore((s) => s.openInSftp);
  const treeWidth = useStore((s) => s.treeWidth);
  const setTreeWidth = useStore((s) => s.setTreeWidth);

  // hooks
  const { t } = useI18n();
  const { editing, form, open, leave, close, dismiss, markDirty, discardDialog } = useEditor<HostForm>();
  const panel = editing === 'new' ? undefined : editing;
  const edited = panel?.kind === 'edit' ? panel.host : undefined;
  const { startMove, handlePointerDown, dragged, over, dropClass, dragGhost, status } = useVaultMove({
    openFolder,
    editedId: edited?.id,
    onLeave: leave,
    onCloseEditor: dismiss,
    onHold: (id) => !openInTree.includes(id) && handleToggle(id),
  });

  // queries
  const { hosts, isLoading } = useHosts();
  const { groups } = useGroups();
  const { connections } = useConnections();
  const { deleteHost } = useHostDelete({ onSuccess: () => setDeleting(undefined) });

  // handle
  const known = allTags(hosts);
  // A tag may be gone after an edit.
  const chosen = tags.filter((tag) => known.includes(tag));
  const folder = groups.find((g) => g.id === openFolder);
  const tree = folderTree(groups, hosts);
  // From the top down to the open one.
  const path = folderPath(groups, folder?.id);
  const inside = path.reduce((nodes, { id }) => nodes.find((n) => n.group.id === id)?.children ?? [], tree);
  const folderIds = groups.map((g) => g.id);
  const { flat, hosts: shown } = visibleHosts(hosts, folderIds, { query, tags: chosen, folderId: folder?.id, sort });
  const isEmpty = !isLoading && hosts.length === 0 && groups.length === 0;
  const handleClear = () => {
    setQuery('');
    setTags([]);
  };
  const handleTreeChange = (ids: string[]) => {
    localStorage.setItem(OPEN_FOLDERS, JSON.stringify(ids));
    setOpenInTree(ids);
  };
  const handleToggle = (id: string) =>
    handleTreeChange(openInTree.includes(id) ? openInTree.filter((o) => o !== id) : [...openInTree, id]);
  /** Opens the folders above it in the tree. */
  const handleReveal = (group?: Group) => {
    const above = folderPath(groups, group?.parentId).map((g) => g.id);

    handleTreeChange([...new Set([...openInTree, ...above])]);
  };
  const handleOpenFolder = (id?: string) => {
    // A search would hide the folder.
    handleClear();
    setOpenFolder(id);
    handleReveal(groups.find((g) => g.id === id));
  };
  const handleNewFolder = () => setNamingFolder({ name: '', parentId: folder?.id });
  const handleDuplicate = (host: Host) =>
    open({ kind: 'copy', host: { ...host, name: nameForCopy(host, t.vault.copyName) } });
  const handleDelete = () => {
    if (!deleting) {
      return;
    }

    if (edited?.id === deleting.id) {
      dismiss();
    }

    deleteHost(deleting.id);
  };

  const emptyText = flat
    ? t.vault.noResults
    : !folder
      ? t.vault.noLooseServers
      : inside.length
        ? t.vault.noServersHere
        : t.vault.emptyFolder;
  const addButton = (
    <Button variant="primary" icon="plus" onClick={() => open('new')}>
      {t.vault.addServer}
    </Button>
  );

  return (
    <>
      {/* Beside an editor a narrow window has no room for it. */}
      <div
        className={cx('relative flex-none', editing ? 'hidden max-w-1/4 @min-[900px]:block' : 'max-w-1/2')}
        style={{ width: treeWidth }}
        onPointerDown={handlePointerDown}
      >
        <FolderTree
          nodes={tree}
          total={hosts.length}
          selected={folder?.id}
          open={openInTree}
          dragged={dragged}
          dragOver={over}
          onToggle={handleToggle}
          onSelect={handleOpenFolder}
          onNew={handleNewFolder}
        />
        <SidebarDivider
          edge="right"
          width={treeWidth}
          limits={FOLDER_TREE}
          label={t.vault.resizeFolders}
          onChange={setTreeWidth}
        />
      </div>
      <div className="bg-card flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
        <div className="flex flex-none flex-wrap items-center gap-2 px-3 pt-3 pb-2">
          <label
            className={cx(
              'border-control bg-card text-muted flex h-8 max-w-75 min-w-45 flex-1 items-center gap-2 rounded-xl border px-3',
              FOCUS_RING,
            )}
          >
            <Icon name="search" />
            <input
              type="search"
              value={query}
              placeholder={t.vault.search}
              aria-label={t.vault.search}
              autoComplete="off"
              spellCheck={false}
              className="text-base-content placeholder:text-muted min-w-0 flex-1 bg-transparent outline-none"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="bg-subtle flex rounded-[10px] p-0.5">
            {(['grid', 'list'] as const).map((v) => (
              <IconButton
                key={v}
                icon={v === 'grid' ? 'grid' : 'rows'}
                label={v === 'grid' ? t.vault.gridView : t.vault.listView}
                aria-pressed={view === v}
                className={cx('h-7!', view === v && 'bg-card shadow-seg')}
                onClick={() => setView(v)}
              />
            ))}
          </div>
          <Button
            variant="ghost"
            icon="sort"
            title={t.vault.sort}
            onClick={() => setSort(sort === 'name' ? 'added' : 'name')}
          >
            {sort === 'name' ? t.vault.sortName : t.vault.sortAdded}
          </Button>
          <div className="ml-auto">{addButton}</div>
        </div>
        {known.length > 0 && (
          <div
            role="group"
            aria-label={t.vault.tags}
            className="flex max-h-16 flex-none flex-wrap items-center gap-1.5 overflow-y-auto px-3 py-1"
          >
            <span className="text-muted">
              <Icon name="tag" />
            </span>
            {known.map((tag) => (
              <button
                key={tag}
                type="button"
                title={tag}
                aria-pressed={chosen.includes(tag)}
                className={cx(
                  'max-w-40 cursor-pointer truncate rounded-lg px-2 py-0.5 text-xs',
                  chosen.includes(tag) ? 'bg-primary text-primary-content' : 'bg-subtle hover:bg-accent-subtle',
                )}
                onClick={() => setTags(chosen.includes(tag) ? chosen.filter((c) => c !== tag) : [...chosen, tag])}
              >
                {tag}
              </button>
            ))}
          </div>
        )}
        {status}
        {/* The key: each folder starts at its top. */}
        <div
          key={folder?.id}
          data-host-list
          className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-3"
          onPointerDown={handlePointerDown}
        >
          {isEmpty ? (
            <div className="grid h-full place-content-center justify-items-center gap-3 text-center">
              <p className="text-muted">{t.vault.empty}</p>
              <div className="flex gap-2">
                <Button icon="import" onClick={() => call('open_settings', { tab: 'sync' })}>
                  {t.vault.importFromGist}
                </Button>
                {addButton}
              </div>
            </div>
          ) : (
            <>
              {!flat && folder && (
                <div className="mt-2 mb-2.5 flex items-center gap-1">
                  <div className="-ml-2 flex min-w-0 flex-1 flex-wrap items-center gap-1">
                    {[undefined, ...path.slice(0, -1)].map((above) => (
                      <Fragment key={above?.id ?? 'all'}>
                        <Button
                          variant="ghost"
                          title={above?.name}
                          data-drop={above?.id ?? ''}
                          className={cx('max-w-40 truncate px-2! py-1!', dropClass(above?.id))}
                          onClick={() => handleOpenFolder(above?.id)}
                        >
                          {above?.name ?? t.vault.all}
                        </Button>
                        <span aria-hidden="true" className="text-muted">
                          /
                        </span>
                      </Fragment>
                    ))}
                    <h2 className="min-w-0 truncate px-2 py-1 font-semibold" title={folder.name}>
                      {folder.name}
                    </h2>
                  </div>
                  <IconButton icon="edit" label={t.vault.renameFolder} onClick={() => setNamingFolder(folder)} />
                  <IconButton
                    icon="right"
                    label={t.vault.moveItem(folder.name)}
                    onClick={() => startMove({ kind: 'folder', id: folder.id })}
                  />
                  <IconButton
                    icon="trash"
                    label={t.vault.deleteItem(folder.name)}
                    onClick={() => setDeletingFolder(folder)}
                  />
                </div>
              )}
              {!flat && (
                <>
                  <div className="mt-2 mb-2.5 flex items-center">
                    <h2 className="text-muted flex-1 text-xs font-semibold">{t.vault.folders}</h2>
                    <Button variant="ghost" icon="plus" onClick={handleNewFolder}>
                      {t.vault.newFolder}
                    </Button>
                  </div>
                  <ul className={CARDS}>
                    {inside.map(({ group, count }) => (
                      <li key={group.id}>
                        <button
                          type="button"
                          data-move-folder={group.id}
                          data-drop={group.id}
                          className={cx(
                            'border-divider bg-base-200 hover:border-base-300 hover:shadow-lift flex w-full cursor-pointer items-center gap-3.5 rounded-[14px] border p-3.5 text-left hover:-translate-y-0.5',
                            dropClass(group.id),
                          )}
                          onClick={() => handleOpenFolder(group.id)}
                        >
                          <span className="bg-subtle grid size-10.5 flex-none place-items-center rounded-[10px]">
                            <Icon name="folder" />
                          </span>
                          <span className="min-w-0">
                            <b className="block truncate text-sm font-semibold" title={group.name}>
                              {group.name}
                            </b>
                            <span className="text-muted text-xs">{t.vault.serverCount(count)}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <h2 className="text-muted mt-5 mb-2.5 text-xs font-semibold">{t.vault.servers}</h2>
                </>
              )}
              {shown.length > 0 ? (
                <ul
                  className={cx(
                    view === 'grid' ? CARDS : '@container overflow-hidden rounded-xl',
                    // Servers take nothing, so they don't react to the pointer either.
                    dragged && 'pointer-events-none',
                  )}
                >
                  {shown.map((host) => (
                    <HostItem
                      key={host.id}
                      view={view}
                      host={host}
                      folder={flat ? folderPathName(groups, host.groupId) : undefined}
                      connection={connections.find((c) => c.hostId === host.id)}
                      selected={edited?.id === host.id}
                      isDragged={dragged === host.id}
                      onConnect={() => openTab(host.id)}
                      onOpenFiles={() => openInSftp(host.id)}
                      onEdit={() => open({ kind: 'edit', host })}
                      onMove={() => startMove({ kind: 'host', id: host.id })}
                      onDelete={() => setDeleting(host)}
                    />
                  ))}
                </ul>
              ) : (
                !isLoading && (
                  <div className="text-muted flex flex-col items-center gap-3 py-8 text-center">
                    <p>{emptyText}</p>
                    {flat && <Button onClick={handleClear}>{t.vault.clearFilters}</Button>}
                  </div>
                )
              )}
            </>
          )}
        </div>
      </div>
      {editing && (
        <HostEditor
          key={form}
          host={edited}
          copyOf={panel?.kind === 'copy' ? panel.host : undefined}
          groups={groups}
          folderId={panel?.kind === 'new' ? panel.folderId : folder?.id}
          tags={known}
          onDirty={markDirty}
          onDuplicate={() => edited && handleDuplicate(edited)}
          onDelete={() => setDeleting(edited)}
          onSaved={dismiss}
          onClose={close}
        />
      )}
      {dragGhost}
      {discardDialog}
      {deleting && (
        <ConfirmDialog
          title={t.vault.deleteTitle(deleting.name)}
          confirmLabel={t.common.delete}
          icon="trash"
          danger
          onConfirm={handleDelete}
          onClose={() => setDeleting(undefined)}
        >
          {t.vault.deleteServerBody}
        </ConfirmDialog>
      )}
      {deletingFolder && (
        <FolderDeleteDialog
          folder={deletingFolder}
          groups={groups}
          hosts={hosts}
          onDeleted={(parentId) => {
            setDeletingFolder(undefined);
            handleOpenFolder(parentId);
          }}
          onClose={() => setDeletingFolder(undefined)}
        />
      )}
      {namingFolder && (
        <FolderNameDialog
          folder={namingFolder}
          groups={groups}
          onSaved={(group) => {
            setNamingFolder(undefined);
            handleReveal(group);
          }}
          onClose={() => setNamingFolder(undefined)}
        />
      )}
    </>
  );
}
