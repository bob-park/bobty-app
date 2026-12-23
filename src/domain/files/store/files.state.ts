export interface FilesState {
  /** The server of the right pane. */
  sftpHostId?: string;
  /** The last folder of each server, and of this computer as `local`. Missing: its home. */
  openFolders: Record<string, string | undefined>;
  chooseSftpHost: (hostId?: string) => void;
  /** Shows a server in the SFTP tab. */
  openInSftp: (hostId: string) => void;
  openFolder: (side: string, path?: string) => void;
}
