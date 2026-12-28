import { useEffect, useId, useRef, useState } from 'react';

import type { FileEntry } from '@/domain/files/apis/files.dto';
import { DeleteDialog, NameDialog } from '@/domain/files/components/FileDialogs';
import FileRow from '@/domain/files/components/FileRow';
import PathField from '@/domain/files/components/PathField';
import useFileDrag from '@/domain/files/hooks/useFileDrag';
import type { FilePaneState } from '@/domain/files/hooks/useFilePane';
import type { Side } from '@/domain/files/store/files.state';
import { FOCUS_RING } from '@/shared/components/form/Field';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { errorMessage } from '@/utils/errorMessage';
import type { FileSort } from '@/utils/fileList';
import { isMac } from '@/utils/platform';
import { moveSelection, select, selectAll } from '@/utils/selection';

import cx from 'classnames';

interface FilePaneProps {
  side: Side;
  label: string;
  title: React.ReactNode;
  pane: FilePaneState;
  /** Files of this pane were dropped on the other one. Missing: there is no other one. */
  onDragOut?: (sources: string[]) => void;
  /** For the narrow tool sidebar: no dates, and new files as well as folders. */
  compact?: boolean;
  /** More buttons in the header. */
  actions?: React.ReactNode;
  /** Instead of the files, while there is no connection. */
  children?: React.ReactNode;
}

const COLUMNS: { id: FileSort; className: string }[] = [
  { id: 'name', className: 'min-w-0 flex-1' },
  // Leaves the names room in a narrow pane.
  { id: 'modified', className: 'w-30 flex-none @max-[360px]:hidden' },
  { id: 'size', className: 'w-18 flex-none justify-end' },
];

type Dialog =
  | { kind: 'create'; isFile?: boolean }
  | { kind: 'rename'; entry: FileEntry }
  | { kind: 'delete'; entries: FileEntry[] };

export default function FilePane({ side, label, title, pane, onDragOut, compact, actions, children }: FilePaneProps) {
  // ref
  const list = useRef<HTMLDivElement>(null);

  // state
  const [dialog, setDialog] = useState<Dialog>();

  // store
  const drop = useStore((s) => (s.fileDrag?.over === side ? s.fileDrag : undefined));

  // hooks
  const { t } = useI18n();
  const id = useId();
  const { handlePointerDown } = useFileDrag(side, pane, onDragOut ?? (() => {}));

  // useEffect
  const { folder, entries, paths, selection, setSelection } = pane;
  const focused = paths.indexOf(selection.focus ?? '');

  useEffect(() => {
    if (focused >= 0) {
      document.getElementById(`${id}-${focused}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [focused, id]);

  useEffect(() => {
    // On macOS ⌘A belongs to the "Select All" menu item, which selects the text of the page instead.
    const handleSelectStart = (e: Event) => {
      if (document.activeElement === list.current) {
        e.preventDefault();
        setSelection(selectAll(paths));
      }
    };

    document.addEventListener('selectstart', handleSelectStart);

    return () => document.removeEventListener('selectstart', handleSelectStart);
  });

  // handle
  const chosen = new Set(selection.paths);
  const selected = entries.filter((e) => chosen.has(e.path));
  const isReady = !!folder && !children;
  // The list of drives on Windows isn't a folder.
  const canCreate = isReady && folder.path !== '';
  const openEntry = (path?: string) => {
    const entry = entries.find((e) => e.path === path);

    if (entry?.leadsToFolder) {
      pane.open(entry.path);
    }
  };
  const pathAt = (e: React.MouseEvent) => (e.target as HTMLElement).closest<HTMLElement>('[data-path]')?.dataset.path;
  /** WebKit scrolls a list that gets the focus by mouse, so the click would end on another row. */
  const handleMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (pathAt(e) !== undefined) {
      e.preventDefault();
      e.currentTarget.focus({ preventScroll: true });
    }
  };
  const handleClick = (e: React.MouseEvent) => {
    const path = pathAt(e);
    const mode = e.shiftKey ? 'range' : (isMac ? e.metaKey : e.ctrlKey) ? 'toggle' : 'one';

    setSelection(path === undefined ? { paths: [] } : select(selection, paths, path, mode));
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const isCommand = isMac ? e.metaKey : e.ctrlKey;
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : undefined;

    if (e.key === 'ArrowUp' && isCommand) {
      if (folder?.parent !== undefined) {
        pane.open(folder.parent);
      }
    } else if (by) {
      setSelection(moveSelection(selection, paths, by, e.shiftKey));
    } else if (e.key === 'Enter') {
      openEntry(selection.focus);
    } else if (isCommand && e.code === 'KeyA') {
      setSelection(selectAll(paths));
    } else {
      return;
    }

    e.preventDefault();
  };
  const empty = pane.query.trim()
    ? t.files.noResults
    : folder?.entries.length
      ? t.files.onlyHidden
      : t.files.emptyFolder;

  return (
    <section
      aria-label={label}
      // Only a real folder takes files.
      data-drop-side={canCreate ? side : undefined}
      className="bg-card relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl"
    >
      <div className="flex h-11 flex-none items-center gap-0.5 pr-2 pl-3">
        <div className="mr-auto flex min-w-0 items-center gap-2 font-semibold">{title}</div>
        {compact && !children && actions}
        {!children && (
          <>
            {compact && (
              <IconButton
                icon="newFile"
                label={t.files.newFile}
                disabled={!canCreate}
                onClick={() => setDialog({ kind: 'create', isFile: true })}
              />
            )}
            <IconButton
              icon={compact ? 'newFolder' : 'plus'}
              label={t.files.newFolder}
              disabled={!canCreate}
              onClick={() => setDialog({ kind: 'create' })}
            />
            <IconButton
              icon="eye"
              label={pane.showsHidden ? t.files.hideHidden : t.files.showHidden}
              aria-pressed={pane.showsHidden}
              className={cx(pane.showsHidden && 'bg-accent-subtle')}
              onClick={pane.toggleHidden}
            />
            <IconButton icon="redo" label={t.files.refresh} onClick={pane.refresh} />
          </>
        )}
        {!compact && actions}
      </div>
      {children ?? (
        <>
          {/* In a narrow pane the search goes below, to leave room for the path. Its note covers the list. */}
          <div className="@container relative flex-none has-[[role=alert]]:z-10">
            <div
              className={cx(
                'border-divider flex items-center gap-0.5 border-b px-2 pb-2',
                compact ? 'flex-wrap gap-y-1.5' : '@max-[372px]:flex-wrap @max-[372px]:gap-y-1.5',
              )}
            >
              <IconButton
                icon="up"
                label={t.files.up}
                disabled={folder?.parent === undefined}
                onClick={() => pane.open(folder?.parent)}
              />
              <IconButton icon="home" label={t.files.home} onClick={() => pane.open()} />
              <PathField
                key={pane.hostId}
                hostId={pane.hostId}
                folder={folder}
                onOpen={(path) => {
                  pane.open(path);
                  list.current?.focus({ preventScroll: true });
                }}
              />
              <label
                className={cx(
                  'border-base-300 text-muted flex h-7.5 flex-none items-center gap-1.5 rounded-xl border px-2.5',
                  compact ? 'mx-1 w-[calc(100%-0.5rem)]' : 'w-34 @max-[372px]:mx-1 @max-[372px]:w-[calc(100%-0.5rem)]',
                  FOCUS_RING,
                )}
              >
                <Icon name="search" />
                <input
                  type="search"
                  value={pane.query}
                  placeholder={t.files.search}
                  aria-label={t.files.search}
                  autoComplete="off"
                  spellCheck={false}
                  className="text-base-content placeholder:text-muted w-full min-w-0 bg-transparent text-xs outline-none"
                  onChange={(e) => pane.setQuery(e.target.value)}
                />
              </label>
            </div>
          </div>
          {/* As wide inside as the list, so that both hide a column at the same width. */}
          <div className="@container mx-1 flex-none px-0.5">
            <div className="text-muted flex h-7.5 items-center gap-2 pr-2.5 pl-7 text-xs">
              {COLUMNS.filter(({ id }) => !compact || id !== 'modified').map((column) => {
                const isSorted = pane.sort === column.id;

                return (
                  <button
                    key={column.id}
                    type="button"
                    aria-label={
                      isSorted
                        ? `${t.files[column.id]}, ${pane.isDesc ? t.files.descending : t.files.ascending}`
                        : undefined
                    }
                    className={cx(
                      'hover:text-base-content flex cursor-pointer items-center gap-1 truncate rounded-md',
                      isSorted && 'text-base-content font-semibold',
                      column.className,
                    )}
                    onClick={() => pane.sortBy(column.id)}
                  >
                    {t.files[column.id]}
                    {isSorted && (
                      <span className={cx('[&>svg]:size-3', !pane.isDesc && 'rotate-180')}>
                        <Icon name="down" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          {pane.error && (
            <div role="alert" className="flex flex-none flex-col items-center gap-3 px-4 py-6 text-center">
              <p className="text-error">{errorMessage(pane.error, t.errors)}</p>
              <Button icon="back" onClick={() => pane.open(pane.back)}>
                {pane.back === undefined ? t.files.home : t.files.goBack}
              </Button>
            </div>
          )}
          <div
            ref={list}
            role="listbox"
            aria-label={label}
            aria-multiselectable
            aria-busy={pane.isLoading}
            aria-activedescendant={focused >= 0 ? `${id}-${focused}` : undefined}
            tabIndex={0}
            className="group/list @container mx-1 mb-1 min-h-0 flex-1 overflow-y-auto rounded-xl p-0.5 -outline-offset-2"
            onPointerDown={onDragOut && handlePointerDown}
            onMouseDown={handleMouseDown}
            onClick={handleClick}
            onDoubleClick={(e) => openEntry(pathAt(e))}
            onKeyDown={handleKeyDown}
          >
            {!pane.error && (
              // A new folder fades in. The list around it stays, and keeps the focus.
              <div key={folder?.path} role="presentation" className="enter-fade flex flex-col gap-0.5">
                {entries.map((entry, i) => (
                  <FileRow
                    key={entry.path}
                    id={`${id}-${i}`}
                    entry={entry}
                    isSelected={chosen.has(entry.path)}
                    isFocused={i === focused}
                    compact={compact}
                  />
                ))}
              </div>
            )}
            {!folder && !pane.error && <p className="text-muted p-6 text-center">{t.files.loading}</p>}
            {folder && !pane.error && entries.length === 0 && <p className="text-muted p-6 text-center">{empty}</p>}
          </div>
          <div className="border-divider flex h-10 flex-none items-center gap-1 border-t pr-1.5 pl-3.5 text-xs">
            <span role="status" className="text-muted mr-auto truncate">
              {folder && (selected.length ? t.files.selected(selected.length) : t.files.items(entries.length))}
            </span>
            {selected.length === 1 && folder?.path !== '' && (
              <Button
                variant="ghost"
                icon="edit"
                className="px-2.5! py-1.5!"
                onClick={() => setDialog({ kind: 'rename', entry: selected[0] })}
              >
                {t.files.rename}
              </Button>
            )}
            {selected.length > 0 && pane.hostId && (
              <Button
                variant="ghost"
                icon="trash"
                className="px-2.5! py-1.5!"
                onClick={() => setDialog({ kind: 'delete', entries: selected })}
              >
                {t.common.delete}
              </Button>
            )}
          </div>
        </>
      )}
      {drop && folder && (
        <div className="enter-fade border-primary bg-card/90 pointer-events-none absolute inset-1 grid place-content-center gap-1 rounded-[10px] border-2 border-dashed p-6 text-center">
          <p className="font-semibold">{side === 'local' ? t.files.dropToDownload : t.files.dropToUpload}</p>
          <p className="text-muted text-xs break-all">{t.files.dropDetail(drop.count, folder.shown)}</p>
        </div>
      )}
      {folder && (dialog?.kind === 'create' || dialog?.kind === 'rename') && (
        <NameDialog
          hostId={pane.hostId}
          folder={folder.path}
          isFile={dialog.kind === 'create' && dialog.isFile}
          entry={dialog.kind === 'rename' ? dialog.entry : undefined}
          onClose={() => setDialog(undefined)}
        />
      )}
      {pane.hostId && dialog?.kind === 'delete' && (
        <DeleteDialog hostId={pane.hostId} entries={dialog.entries} onClose={() => setDialog(undefined)} />
      )}
    </section>
  );
}
