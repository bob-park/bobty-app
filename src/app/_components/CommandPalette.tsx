import { useEffect, useRef, useState } from 'react';

import { useConnections } from '@/domain/ssh/queries/connections';
import HostIcon from '@/domain/vault/components/HostIcon';
import { useGroups } from '@/domain/vault/queries/groups';
import { useHosts } from '@/domain/vault/queries/hosts';
import Icon from '@/shared/components/icons/Icon';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { folderPathName } from '@/utils/folderTree';
import { visibleHosts } from '@/utils/hostList';

import cx from 'classnames';

/** Server search. Render it only while open. */
export default function CommandPalette({ onClose }: { onClose: () => void }) {
  // ref
  const dialog = useRef<HTMLDialogElement>(null);

  // state
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  // store
  const openTab = useStore((s) => s.openTab);

  // hooks
  const { t } = useI18n();

  // queries
  const { hosts } = useHosts();
  const { groups } = useGroups();
  const { connections } = useConnections();

  // useEffect
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    document.getElementById(`palette-${selected}`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  // handle
  // Without folders an empty search lists every server.
  const found = visibleHosts(hosts, [], { query, tags: [], sort: 'name' }).hosts;
  const handleOpen = (hostId: string) => {
    dialog.current?.close();
    openTab(hostId);
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];

    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }

    if (step && found.length > 0) {
      e.preventDefault();
      setSelected((selected + step + found.length) % found.length);
    } else if (e.key === 'Enter' && found[selected]) {
      e.preventDefault();
      handleOpen(found[selected].id);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-label={t.main.search}
      className="border-base-300 bg-card text-base-content mx-auto mt-[12vh] w-140 max-w-[90vw] overflow-hidden rounded-2xl border shadow-xl backdrop:bg-black/40"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <div className="border-divider text-muted flex items-center gap-2.5 border-b px-4">
        <Icon name="search" />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={found[selected] && `palette-${selected}`}
          aria-label={t.vault.search}
          placeholder={t.vault.search}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          className="text-base-content placeholder:text-muted h-12 flex-1 bg-transparent outline-none"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(0);
          }}
          onKeyDown={handleKeyDown}
        />
      </div>
      <ul id="palette-list" role="listbox" aria-label={t.vault.servers} className="max-h-[50vh] overflow-y-auto p-1.5">
        {found.map((host, i) => {
          const folder = folderPathName(groups, host.groupId);
          const isConnected = connections.some((c) => c.hostId === host.id);

          return (
            <li
              key={host.id}
              id={`palette-${i}`}
              role="option"
              aria-selected={i === selected}
              className={cx(
                'flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2',
                i === selected && 'bg-accent-subtle',
              )}
              onPointerMove={() => setSelected(i)}
              onClick={() => handleOpen(host.id)}
            >
              <HostIcon os={host.os} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 font-semibold">
                  <span className="truncate">{host.name}</span>
                  {isConnected && (
                    <span
                      role="img"
                      aria-label={t.main.connected}
                      className="bg-success size-1.75 flex-none rounded-full"
                    />
                  )}
                </span>
                <span className={cx('block truncate text-xs', i !== selected && 'text-muted')}>
                  {host.username}@{host.address}
                </span>
              </span>
              {folder && (
                <span
                  className={cx('flex max-w-40 min-w-0 items-center gap-1.5 text-xs', i !== selected && 'text-muted')}
                >
                  <Icon name="folder" />
                  <span className="truncate" data-tip={folder}>
                    {folder}
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {found.length === 0 && (
        <p role="status" className="text-muted px-4 pb-5 text-center">
          {hosts.length === 0 ? t.main.noServers : t.vault.noResults}
        </p>
      )}
    </dialog>
  );
}
