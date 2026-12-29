import { useEffect, useRef, useState } from 'react';

import { MoreButton } from '@/domain/vault/components/VaultMenus';
import { DROP_OUTLINE } from '@/domain/vault/hooks/useVaultMove';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import type { FolderNode } from '@/utils/folderTree';
import { visibleRows } from '@/utils/folderTree';
import { stepOption } from '@/utils/listbox';

import cx from 'classnames';

interface FolderTreeProps {
  nodes: FolderNode[];
  /** Of all servers. */
  total: number;
  /** Empty for "All". */
  selected?: string;
  /** Ids of the open folders. */
  open: string[];
  /** The id of what is dragged, also a server. */
  dragged?: string;
  /** The row a dragged item would go to. */
  dragOver?: { id?: string };
  onToggle: (id: string) => void;
  onSelect: (id?: string) => void;
  onNew: () => void;
  onMenu: (id: string, anchor: HTMLElement) => void;
}

interface Row {
  /** Empty for "All". */
  id?: string;
  parentId?: string;
  name: string;
  depth: number;
  count: number;
  /** Only with folders inside. */
  isOpen?: boolean;
}

/** A deep row is wider than the column, so its name counts, not the row. */
const showName = (row?: Element) =>
  row?.querySelector('[title]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

/** All folders, left of the servers. One tab stop; the arrow keys move inside. */
export default function FolderTree({
  nodes,
  total,
  selected,
  open,
  dragged,
  dragOver,
  onToggle,
  onSelect,
  onNew,
  onMenu,
}: FolderTreeProps) {
  // ref
  const tree = useRef<HTMLDivElement>(null);

  // state
  const [focused, setFocused] = useState<{ id?: string }>();

  // hooks
  const { t } = useI18n();

  // useEffect
  useEffect(() => {
    showName(tree.current?.querySelector('[aria-selected="true"]') ?? undefined);
  }, [selected]);

  // handle
  const rows: Row[] = [
    { name: t.vault.all, depth: 0, count: total },
    ...visibleRows(nodes, open).map(({ group, depth, count, children }) => ({
      ...group,
      depth,
      count,
      isOpen: children.length ? open.includes(group.id) : undefined,
    })),
  ];
  // The selected one may be inside a closed folder.
  const tabStop =
    (focused && rows.find((row) => row.id === focused.id)) ?? rows.find((row) => row.id === selected) ?? rows[0];
  const handleFocus = (index: number) => {
    const row = tree.current?.querySelectorAll<HTMLElement>('[role="treeitem"]')[index];

    row?.focus();
    showName(row);
  };
  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    // The menu button in a row has its own keys.
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) {
      return;
    }

    const { id, parentId, isOpen } = rows[index];
    const to = stepOption(rows.length, index, e.key);

    if (to !== undefined) {
      handleFocus(to);
    } else if (e.key === 'ArrowRight' && isOpen) {
      handleFocus(index + 1);
    } else if (id && ((e.key === 'ArrowRight' && isOpen === false) || (e.key === 'ArrowLeft' && isOpen))) {
      onToggle(id);
    } else if (e.key === 'ArrowLeft' && parentId) {
      handleFocus(rows.findIndex((row) => row.id === parentId));
    } else if (e.key === 'Enter' || e.key === ' ') {
      onSelect(id);
    } else {
      return;
    }

    e.preventDefault();
  };

  return (
    <div className="bg-card flex h-full flex-col overflow-hidden rounded-xl">
      <div className="flex flex-none items-center pt-3 pr-2 pb-2 pl-4">
        <h2 className="flex-1 truncate font-semibold">{t.vault.folders}</h2>
        <IconButton icon="newFolder" label={t.vault.newFolder} onClick={onNew} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">
        {/* Grows sideways when folders are nested too deep for the column. */}
        <div
          ref={tree}
          role="tree"
          aria-label={t.vault.folders}
          className="min-w-min"
          onBlur={() => setFocused(undefined)}
        >
          {rows.map((row, i) => {
            const { id, name, depth, count, isOpen } = row;
            const isSelected = id === selected;

            return (
              <div
                key={id ?? 'all'}
                role="treeitem"
                data-hover
                data-move-folder={id}
                data-drop={id ?? ''}
                tabIndex={row === tabStop ? 0 : -1}
                aria-level={depth + 1}
                aria-expanded={isOpen}
                aria-selected={isSelected}
                aria-label={name}
                aria-description={t.vault.serverCount(count)}
                className={cx(
                  'flex h-8 cursor-pointer items-center gap-1.5 rounded-lg pr-2 focus-visible:-outline-offset-2',
                  // Muted text is too faint on these colors in the dark theme.
                  isSelected
                    ? 'bg-accent-subtle font-semibold [--vee-muted:var(--color-base-content)]'
                    : !dragged && 'hover:bg-subtle hover:[--vee-muted:var(--color-base-content)]',
                  dragged && dragged === id && 'opacity-50',
                  dragOver && dragOver.id === id && DROP_OUTLINE,
                )}
                style={{ paddingLeft: 4 + depth * 14 }}
                onFocus={() => setFocused({ id })}
                onClick={() => onSelect(id)}
                onKeyDown={(e) => handleKeyDown(e, i)}
              >
                <span
                  aria-hidden="true"
                  className={cx('text-muted grid h-full w-5 flex-none place-items-center', !isOpen && '-rotate-90')}
                  onClick={(e) => {
                    if (id && isOpen !== undefined) {
                      e.stopPropagation();
                      onToggle(id);
                    }
                  }}
                >
                  {isOpen !== undefined && <Icon name="down" />}
                </span>
                <Icon name={id ? 'folder' : 'server'} />
                <span className="w-12 flex-none grow truncate" title={name}>
                  {name}
                </span>
                <span className="text-muted text-[11px] tabular-nums">{count}</span>
                {id && (
                  <MoreButton name={name} tabIndex={-1} className="size-6!" onMenu={(anchor) => onMenu(id, anchor)} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
