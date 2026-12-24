import { Fragment, useEffect, useId, useRef, useState } from 'react';

import { useConnections } from '@/domain/ssh/queries/connections';
import type { Group } from '@/domain/vault/apis/groups.dto';
import type { Host } from '@/domain/vault/apis/hosts.dto';
import HostIcon from '@/domain/vault/components/HostIcon';
import { useGroups } from '@/domain/vault/queries/groups';
import { useHosts } from '@/domain/vault/queries/hosts';
import { FOCUS_RING } from '@/shared/components/form/Field';
import Icon from '@/shared/components/icons/Icon';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { folderPath, folderPathName } from '@/utils/folderTree';
import { childFolders, visibleHosts } from '@/utils/hostList';
import { stepOption } from '@/utils/listbox';

import cx from 'classnames';

interface HostChooserProps {
  current?: Host;
  isVisible: boolean;
  /** Back to the files of the current server. */
  onBack?: () => void;
}

type Item = { kind: 'folder'; group: Group; count: number } | { kind: 'host'; host: Host };

/** The servers, in place of the server pane's files. */
export default function HostChooser({ current, isVisible, onBack }: HostChooserProps) {
  // ref
  const input = useRef<HTMLInputElement>(null);

  // state
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState(current?.groupId);
  const [marked, setMarked] = useState(0);

  // store
  const chooseSftpHost = useStore((s) => s.chooseSftpHost);
  const showTab = useStore((s) => s.showTab);

  // hooks
  const { t } = useI18n();
  const id = useId();

  // queries
  const { hosts, isLoading } = useHosts();
  const { groups } = useGroups();
  const { connections } = useConnections();

  // useEffect
  useEffect(() => {
    if (isVisible) {
      input.current?.focus();
    }
  }, [isVisible]);

  useEffect(() => {
    // The marked row, as the input names it.
    document
      .getElementById(input.current?.getAttribute('aria-activedescendant') ?? '')
      ?.scrollIntoView({ block: 'nearest' });
  }, [marked]);

  // handle
  // A folder that is gone leaves no path: back at the top.
  const path = folderPath(groups, folder);
  const open = path.at(-1)?.id;
  const { flat, hosts: found } = visibleHosts(
    hosts,
    groups.map((g) => g.id),
    { query, tags: [], folderId: open, sort: 'name' },
  );
  const folders = flat ? [] : childFolders(hosts, groups, open);
  const items: Item[] = [
    ...folders.map((f) => ({ kind: 'folder' as const, ...f })),
    ...found.map((host) => ({ kind: 'host' as const, host })),
  ];
  const firstHost = folders.length;
  // The list may shrink under the mark: a folder or a server removed elsewhere.
  const at = Math.min(marked, items.length - 1);
  const handleFolder = (folderId?: string) => {
    setFolder(folderId);
    setMarked(0);
    input.current?.focus();
  };
  const handlePick = (item: Item) => {
    switch (item.kind) {
      case 'folder':
        handleFolder(item.group.id);
        break;
      case 'host':
        chooseSftpHost(item.host.id);
        break;
    }
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }

    const to = e.key.startsWith('Arrow') ? stepOption(items.length, at, e.key) : undefined;

    if (to !== undefined) {
      setMarked(to);
    } else if (e.key === 'Enter' && items[at]) {
      handlePick(items[at]);
    } else if (e.key === 'Escape' && query) {
      setQuery('');
      setMarked(0);
    } else if (e.key === 'Escape' && open) {
      handleFolder(path.at(-2)?.id);
    } else if (e.key === 'Escape' && onBack) {
      onBack();
    } else {
      return;
    }

    e.preventDefault();
  };

  if (!isLoading && hosts.length === 0) {
    return (
      <div className="grid flex-1 place-content-center justify-items-center gap-3 p-6 text-center">
        <p className="text-muted">{t.files.noServers}</p>
        <Button icon="server" onClick={() => showTab('vault')}>
          {t.files.openVault}
        </Button>
      </div>
    );
  }

  return (
    <div className="enter-fade flex min-h-0 flex-1 flex-col">
      <label
        className={cx(
          'border-base-300 text-muted mx-3 mt-1 mb-2 flex h-8 flex-none items-center gap-2 rounded-xl border px-3',
          FOCUS_RING,
        )}
      >
        <Icon name="search" />
        <input
          ref={input}
          role="combobox"
          aria-expanded
          aria-controls={`${id}-list`}
          aria-activedescendant={items[at] && `${id}-${at}`}
          aria-label={t.vault.search}
          placeholder={t.vault.search}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          className="text-base-content placeholder:text-muted min-w-0 flex-1 bg-transparent outline-none"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setMarked(0);
          }}
          onKeyDown={handleKeyDown}
        />
      </label>
      {open && !flat && (
        <nav
          aria-label={t.files.folderPath}
          className="text-muted mx-3 mb-1 flex flex-none flex-wrap items-center gap-1 [overflow-wrap:anywhere]"
          onKeyDown={(e) => e.key === 'Escape' && handleKeyDown(e)}
        >
          {[undefined, ...path].map((group, i) => {
            const name = group?.name ?? t.vault.all;

            return (
              <Fragment key={group?.id ?? 'all'}>
                {i > 0 && (
                  <span aria-hidden="true" className="flex-none -rotate-90">
                    <Icon name="down" />
                  </span>
                )}
                {i === path.length ? (
                  <span aria-current="true" className="text-base-content min-w-0 px-1.5 font-semibold">
                    {name}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="hover:bg-subtle hover:text-base-content min-w-0 cursor-pointer rounded-lg px-1.5 py-1 text-left"
                    onClick={() => handleFolder(group?.id)}
                  >
                    {name}
                  </button>
                )}
              </Fragment>
            );
          })}
        </nav>
      )}
      <div
        id={`${id}-list`}
        role="listbox"
        aria-label={t.vault.servers}
        className="min-h-0 overflow-y-auto px-1.5 pb-2"
      >
        {items.map((item, i) => {
          const isMarked = i === at;
          const muted = cx('truncate text-xs', !isMarked && 'text-muted');
          const hostFolder = item.kind === 'host' && flat && folderPathName(groups, item.host.groupId);

          return (
            <div key={item.kind === 'host' ? item.host.id : item.group.id} role="presentation">
              {i === 0 && item.kind === 'folder' && <Heading text={t.vault.folders} />}
              {i === firstHost && !flat && <Heading text={t.vault.servers} />}
              <div
                id={`${id}-${i}`}
                role="option"
                aria-selected={item.kind === 'host' && item.host.id === current?.id}
                className={cx(
                  'flex min-h-9 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5',
                  isMarked && 'bg-accent-subtle',
                )}
                onPointerMove={() => !isMarked && setMarked(i)}
                onClick={() => handlePick(item)}
              >
                {item.kind === 'folder' && (
                  <>
                    <Icon name="folder" />
                    <span className="min-w-0 flex-1 truncate" data-tip={item.group.name}>
                      {item.group.name}
                    </span>
                    <span className={muted}>{t.vault.serverCount(item.count)}</span>
                    <span aria-hidden="true" className={cx('-rotate-90', !isMarked && 'text-muted')}>
                      <Icon name="down" />
                    </span>
                  </>
                )}
                {item.kind === 'host' && (
                  <>
                    <HostIcon os={item.host.os} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 font-semibold">
                        <span className="truncate" data-tip={item.host.name}>
                          {item.host.name}
                        </span>
                        {connections.some((c) => c.hostId === item.host.id) && (
                          <span
                            role="img"
                            aria-label={t.main.connected}
                            className="bg-success size-1.75 flex-none rounded-full"
                          />
                        )}
                      </span>
                      <span className={cx('block', muted)}>
                        {item.host.username}@{item.host.address}
                      </span>
                    </span>
                    {hostFolder && (
                      <span className={cx('flex max-w-40 min-w-0 items-center gap-1.5', muted)}>
                        <Icon name="folder" />
                        <span className="truncate" data-tip={hostFolder}>
                          {hostFolder}
                        </span>
                      </span>
                    )}
                    {item.host.id === current?.id && <Icon name="check" />}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {items.length === 0 && (flat || open) && (
        <p role="status" className="text-muted px-4 py-5 text-center">
          {flat ? t.vault.noResults : t.vault.noServersHere}
        </p>
      )}
      {/* Says which folder is open: the mark often stays on the first row. */}
      <p role="status" className="sr-only">
        {flat ? '' : (folderPathName(groups, open) ?? t.vault.all)}
      </p>
    </div>
  );
}

function Heading({ text }: { text: string }) {
  return <p className="text-muted truncate px-3 pt-2.5 pb-1 text-xs font-semibold">{text}</p>;
}
