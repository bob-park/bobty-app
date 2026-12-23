/** A server with an open SSH connection. */
export interface ConnectionInfo {
  hostId: string;
  /** Missing until the first measurement. */
  latencyMs?: number;
}
