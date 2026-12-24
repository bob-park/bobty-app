import type { Stats } from '@/domain/tools/apis/stats.dto';

/** The time a graph shows. */
export const WINDOW_MS = 5 * 60 * 1000;

export interface Rates {
  /** 1 = every core busy. */
  cpu: number;
  /** Bytes per second. */
  netIn: number;
  netOut: number;
}

/** `undefined` when the counters started over between the samples, or nothing was counted. */
export function rates(prev: Stats, next: Stats): Rates | undefined {
  const seconds = (next.uptimeMs - prev.uptimeMs) / 1000;
  const total = next.cpuTotal - prev.cpuTotal;
  const busy = next.cpuBusy - prev.cpuBusy;
  const netIn = next.netIn - prev.netIn;
  const netOut = next.netOut - prev.netOut;

  if (seconds <= 0 || total <= 0 || busy < 0 || netIn < 0 || netOut < 0) {
    return undefined;
  }

  return { cpu: Math.min(1, busy / total), netIn: netIn / seconds, netOut: netOut / seconds };
}

/** Drops samples older than the graph, and all of them after a reboot. */
export function addSample(samples: Stats[], next: Stats): Stats[] {
  const last = samples.at(-1);
  const kept =
    last && last.uptimeMs <= next.uptimeMs ? samples.filter((s) => next.uptimeMs - s.uptimeMs <= WINDOW_MS) : [];

  return [...kept, next];
}
