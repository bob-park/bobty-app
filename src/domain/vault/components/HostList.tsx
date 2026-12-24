import { useState } from 'react';

import { useConnections } from '@/domain/ssh/queries/connections';
import type { Group } from '@/domain/vault/apis/groups.dto';
import type { Host } from '@/domain/vault/apis/hosts.dto';
import HostEditor from '@/domain/vault/components/HostEditor';
import HostItem from '@/domain/vault/components/HostItem';
import useEditor from '@/domain/vault/components/useEditor';
import { useGroupDelete, useGroupSave, useGroups } from '@/domain/vault/queries/groups';
import { useHostDelete, useHosts } from '@/domain/vault/queries/hosts';
import call from '@/shared/api';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import { FOCUS_RING } from '@/shared/components/form/Field';
import TextField from '@/shared/components/form/TextField';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import useStoredState from '@/shared/hooks/useStoredState';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { allTags, visibleHosts } from '@/utils/hostList';

import cx from 'classnames';

const CARDS = 'grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3';

export default function HostList() {
  // state
  const [query, setQuery] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [openFolder, setOpenFolder] = useState<string>();
  const [view, setView] = useStoredState('vault.view', ['grid', 'list']);
  const [sort, setSort] = useStoredState('vault.sort', ['name', 'added']);
  const [deleting, setDeleting] = useState<Host>();
  const [deletingFolder, setDeletingFolder] = useState<Group>();
  const [namingFolder, setNamingFolder] = useState<{ id?: string; name: string; parentId?: string }>();

  // store
  const openTab = useStore((s) => s.openTab);
  const openInSftp = useStore((s) => s.openInSftp);

  // hooks
  const { t } = useI18n();
  const { editing, form, open, leave, close, markDirty, discardDialog } = useEditor<Host>();

  // queries
  const { hosts, isLoading } = useHosts();
  const { groups } = useGroups();
  const { connections } = useConnections();
  const { deleteHost } = useHostDelete({ onSuccess: () => setDeleting(undefined) });
  const { saveGroup } = useGroupSave({ onSuccess: () => setNamingFolder(undefined) });
  const { deleteGroup } = useGroupDelete({ onSuccess: () => setDeletingFolder(undefined) });

  // handle
  const known = allTags(hosts);
  // A tag may be gone after an edit.
  const chosen = tags.filter((tag) => known.includes(tag));
  const folder = groups.find((g) => g.id === openFolder);
  const folderIds = groups.map((g) => g.id);
  const { flat, hosts: shown } = visibleHosts(hosts, folderIds, { query, tags: chosen, folderId: folder?.id, sort });
  const isEmpty = !isLoading && hosts.length === 0 && groups.length === 0;
  const handleClear = () => {
    setQuery('');
    setTags([]);
  };
  const handleDelete = () => {
    if (!deleting) {
      return;
    }

    if (editing !== 'new' && editing?.id === deleting.id) {
      close();
    }

    deleteHost(deleting.id);
  };

  const addButton = (
    <Button variant="primary" icon="plus" onClick={() => open('new')}>
      {t.vault.addServer}
    </Button>
  );

  return (
    <>
      <div className="bg-card flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
        <div className="flex flex-none flex-wrap items-center gap-2 px-3 pt-3 pb-2">
          <label
            className={cx(
              'border-base-300 bg-card text-muted flex h-8 max-w-75 min-w-45 flex-1 items-center gap-2 rounded-xl border px-3',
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
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-3">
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
                <div className="mt-2 mb-2.5 flex items-center gap-2">
                  <Button variant="ghost" icon="back" className="px-2!" onClick={() => setOpenFolder(undefined)}>
                    {t.vault.all}
                  </Button>
                  <h2 className="min-w-0 flex-1 truncate font-semibold">{folder.name}</h2>
                  <Button variant="ghost" icon="edit" onClick={() => setNamingFolder(folder)}>
                    {t.vault.rename}
                  </Button>
                  <Button variant="ghost" icon="trash" onClick={() => setDeletingFolder(folder)}>
                    {t.common.delete}
                  </Button>
                </div>
              )}
              {!flat && !folder && (
                <>
                  <div className="mt-2 mb-2.5 flex items-center">
                    <h2 className="text-muted flex-1 text-xs font-semibold">{t.vault.folders}</h2>
                    <Button variant="ghost" icon="plus" onClick={() => setNamingFolder({ name: '' })}>
                      {t.vault.newFolder}
                    </Button>
                  </div>
                  <ul className={CARDS}>
                    {groups.map((g) => (
                      <li key={g.id}>
                        <button
                          type="button"
                          className="border-divider bg-base-200 hover:border-base-300 hover:shadow-lift flex w-full cursor-pointer items-center gap-3.5 rounded-[14px] border p-3.5 text-left hover:-translate-y-0.5"
                          onClick={() => setOpenFolder(g.id)}
                        >
                          <span className="bg-subtle grid size-10.5 flex-none place-items-center rounded-[10px]">
                            <Icon name="folder" />
                          </span>
                          <span className="min-w-0">
                            <b className="block truncate text-sm font-semibold">{g.name}</b>
                            <span className="text-muted text-xs">
                              {t.vault.serverCount(hosts.filter((h) => h.groupId === g.id).length)}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <h2 className="text-muted mt-5 mb-2.5 text-xs font-semibold">{t.vault.servers}</h2>
                </>
              )}
              {shown.length > 0 ? (
                <ul className={view === 'grid' ? CARDS : '@container overflow-hidden rounded-xl'}>
                  {shown.map((host) => (
                    <HostItem
                      key={host.id}
                      view={view}
                      host={host}
                      folder={flat ? groups.find((g) => g.id === host.groupId)?.name : undefined}
                      connection={connections.find((c) => c.hostId === host.id)}
                      selected={editing !== 'new' && editing?.id === host.id}
                      onConnect={() => openTab(host.id)}
                      onOpenFiles={() => openInSftp(host.id)}
                      onEdit={() => open(host)}
                      onDelete={() => setDeleting(host)}
                    />
                  ))}
                </ul>
              ) : (
                !isLoading && (
                  <div className="text-muted flex flex-col items-center gap-3 py-8 text-center">
                    <p>{flat ? t.vault.noResults : folder ? t.vault.emptyFolder : t.vault.noLooseServers}</p>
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
          host={editing === 'new' ? undefined : editing}
          groups={groups}
          folderId={folder?.id}
          tags={known}
          onDirty={markDirty}
          onLeave={leave}
          onDelete={() => editing !== 'new' && setDeleting(editing)}
          onSaved={close}
          onClose={close}
        />
      )}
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
        <ConfirmDialog
          title={t.vault.deleteTitle(deletingFolder.name)}
          confirmLabel={t.common.delete}
          icon="trash"
          danger
          onConfirm={() => deleteGroup(deletingFolder.id)}
          onClose={() => setDeletingFolder(undefined)}
        >
          {t.vault.deleteFolderBody}
        </ConfirmDialog>
      )}
      {namingFolder && (
        <ConfirmDialog
          title={namingFolder.id ? t.vault.renameFolder : t.vault.newFolder}
          confirmLabel={t.common.save}
          disabled={!namingFolder.name.trim()}
          onConfirm={() => saveGroup(namingFolder)}
          onClose={() => setNamingFolder(undefined)}
        >
          <TextField
            label={t.vault.name}
            value={namingFolder.name}
            autoFocus
            onChange={(name) => setNamingFolder({ ...namingFolder, name })}
          />
        </ConfirmDialog>
      )}
    </>
  );
}
