import type { Process, Processes } from '@/domain/tools/apis/processes.dto';

const TICKS_PER_SECOND = 100;

export interface ProcessRow extends Omit<Process, 'ticks'> {
  /** 1 = one full core. Unknown until the second sample. */
  cpu?: number;
}

export type ProcessSort = 'name' | 'user' | 'cpu' | 'memory';

interface RowFilter {
  query: string;
  sort: ProcessSort;
  desc: boolean;
}

export function usage(prev: Processes | undefined, next: Processes): ProcessRow[] {
  const seconds = prev ? (next.uptimeMs - prev.uptimeMs) / 1000 : 0;
  const before = new Map(prev?.list.map((p) => [p.pid, p.ticks]));

  return next.list.map(({ ticks, ...process }) => {
    // Fewer ticks: another process got the same number.
    const used = ticks - (before.get(process.pid) ?? ticks);

    return { ...process, cpu: seconds > 0 ? Math.max(0, used) / TICKS_PER_SECOND / seconds : undefined };
  });
}

export function visibleRows(rows: ProcessRow[], { query, sort, desc }: RowFilter): ProcessRow[] {
  const text = query.trim().toLowerCase();
  const compare = (a: ProcessRow, b: ProcessRow) =>
    sort === 'name' || sort === 'user' ? a[sort].localeCompare(b[sort]) : (a[sort] ?? 0) - (b[sort] ?? 0);

  return rows
    .filter((r) => [r.name, r.user, String(r.pid)].some((value) => value.toLowerCase().includes(text)))
    .sort((a, b) => (desc ? -compare(a, b) : compare(a, b)) || a.pid - b.pid);
}
