export interface Process {
  pid: number;
  name: string;
  user: string;
  /** CPU time so far, 100 per second. */
  ticks: number;
  /** In bytes. */
  memory: number;
}

export interface Processes {
  uptimeMs: number;
  list: Process[];
}
