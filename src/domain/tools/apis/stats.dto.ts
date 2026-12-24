export interface Disk {
  mount: string;
  used: number;
  total: number;
}

/** One sample. The CPU and network numbers are counters since the start of the server. */
export interface Stats {
  uptimeMs: number;
  cpuBusy: number;
  cpuTotal: number;
  /** In bytes, like everything below. */
  memUsed: number;
  memTotal: number;
  netIn: number;
  netOut: number;
  disks: Disk[];
  os: string;
  kernel: string;
}
