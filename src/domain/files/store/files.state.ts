/** `panel`: the files in the tool sidebar. */
export type Side = 'local' | 'remote' | 'panel';

/** Files on their way over the panes, from the other pane or from Finder. */
export interface FileDrag {
  count: number;
  /** The pane that would take them. */
  over?: Side;
  /** Of the pointer. Finder draws its own. */
  at?: { x: number; y: number };
}

export interface FilesState {
  fileDrag?: FileDrag;
  setFileDrag: (drag?: FileDrag) => void;
  /** The server of the right pane. */
  sftpHostId?: string;
  /** The right pane shows the list of servers over the files of the current one. */
  isChoosingSftpHost: boolean;
  setChoosingSftpHost: (isChoosing: boolean) => void;
  /** The last folder of each pane: `local`, a server's id, or `panel` with the id. Missing: its home. */
  openFolders: Record<string, string | undefined>;
  chooseSftpHost: (hostId?: string) => void;
  /** Shows a server in the SFTP tab. */
  openInSftp: (hostId: string) => void;
  openFolder: (side: string, path?: string) => void;
  /** The history of transfers, right of the panes. */
  isHistoryOpen: boolean;
  toggleHistory: () => void;
}
