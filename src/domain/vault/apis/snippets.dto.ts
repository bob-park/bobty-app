export interface Snippet {
  id: string;
  name: string;
  command: string;
  updatedAt: number;
}

export interface SnippetInput {
  /** Empty adds a snippet. */
  id?: string;
  /** As in `HostInput`. */
  basedOn?: number;
  name: string;
  command: string;
}
