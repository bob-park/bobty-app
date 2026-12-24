export interface PortInfo {
  id: number;
  hostId: string;
  /** As `Pane.server`. */
  server: string;
  /** On this computer. */
  local: number;
  /** On the server. */
  remote: number;
  /** Found on the server, not added by hand. */
  isAuto: boolean;
  /** An error code. The port stays in the list. */
  error: string | null;
}
