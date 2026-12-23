export interface FileEntry {
  /** Opaque: only pass it back. */
  path: string;
  name: string;
  kind: 'file' | 'folder' | 'link' | 'other';
  /** A folder, or a link to one. */
  leadsToFolder: boolean;
  isHidden: boolean;
  size: number;
  /** Milliseconds. */
  modified?: number;
}

export interface Folder {
  /** Opaque, like the paths of entries. Empty for the list of drives on Windows. */
  path: string;
  /** `path` for people. */
  shown: string;
  parent?: string;
  entries: FileEntry[];
}
