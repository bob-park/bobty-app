import { useMemo, useState } from 'react';

import { useFolder } from '@/domain/files/queries/files';
import type { Side } from '@/domain/files/store/files.state';
import useStoredState from '@/shared/hooks/useStoredState';
import { useStore } from '@/shared/store/rootStore';
import type { FileSort } from '@/utils/fileList';
import { visibleFiles } from '@/utils/fileList';
import type { Selection } from '@/utils/selection';
import { NOTHING, keepExisting } from '@/utils/selection';

/** What the user does within one folder. Another folder starts over. */
interface View {
  of: string;
  query: string;
  selection: Selection;
  /** Where the user came from. */
  back?: string;
}

/** The folder shown in one pane. Without a `hostId`: this computer. */
export default function useFilePane(side: Side, hostId: string | undefined, enabled: boolean) {
  const key = side === 'panel' ? `panel ${hostId}` : (hostId ?? 'local');

  // state
  const [stored, setView] = useState<View>();
  const [sort, setSort] = useStoredState<FileSort>(`files.${side}.sort`, ['name', 'modified', 'size']);
  const [order, setOrder] = useStoredState(`files.${side}.order`, ['asc', 'desc']);
  const [hidden, setHidden] = useStoredState(`files.${side}.hidden`, ['no', 'yes']);

  // store
  const path = useStore((s) => s.openFolders[key]);
  const openFolder = useStore((s) => s.openFolder);

  // queries
  const { folder, error, isLoading, refetch } = useFolder(hostId, path, enabled);

  // handle
  const of = `${key}\n${path ?? ''}`;
  const view: View = stored?.of === of ? stored : { of, query: '', selection: NOTHING };
  const handleOpen = (to?: string) => {
    // Going up selects the folder it came from.
    const from = to === folder?.parent && folder?.path;

    setView({
      of: `${key}\n${to ?? ''}`,
      query: '',
      selection: from ? { paths: [from], anchor: from, focus: from } : NOTHING,
      back: folder?.path,
    });
    openFolder(key, to);
  };

  // memorize
  const { query } = view;
  const entries = useMemo(
    () => visibleFiles(folder?.entries ?? [], { sort, desc: order === 'desc', hidden: hidden === 'yes', query }),
    [folder, sort, order, hidden, query],
  );
  const paths = useMemo(() => entries.map((e) => e.path), [entries]);
  const selection = useMemo(() => keepExisting(view.selection, paths), [view.selection, paths]);

  return {
    hostId,
    folder: enabled ? folder : undefined,
    error: enabled ? error : undefined,
    isLoading,
    refresh: () => {
      void refetch();
    },
    open: handleOpen,
    back: view.back,
    entries,
    paths,
    selection,
    setSelection: (next: Selection) => setView({ ...view, selection: next }),
    query,
    setQuery: (next: string) => setView({ ...view, query: next }),
    sort,
    isDesc: order === 'desc',
    sortBy: (by: FileSort) => {
      setOrder(by === sort && order === 'asc' ? 'desc' : 'asc');
      setSort(by);
    },
    showsHidden: hidden === 'yes',
    toggleHidden: () => setHidden(hidden === 'yes' ? 'no' : 'yes'),
  };
}

export type FilePaneState = ReturnType<typeof useFilePane>;
