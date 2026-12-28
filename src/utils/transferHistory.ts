import type { HistoryEntry } from '@/domain/files/apis/history.dto';
import type { Locale } from '@/shared/i18n/locale';

import { formatSize } from './fileList.ts';

/** What arrived, and of how much if not all did. Nothing for a file that failed: its size is unknown. */
export function historySize(
  { status, doneBytes, totalBytes }: Pick<HistoryEntry, 'status' | 'doneBytes' | 'totalBytes'>,
  locale: Locale,
) {
  if (status !== 'done' && totalBytes === 0) {
    return undefined;
  }

  const done = formatSize(doneBytes, locale);

  return doneBytes < totalBytes ? `${done} / ${formatSize(totalBytes, locale)}` : done;
}

/** Keeps the order: the newest first. */
export function groupByDay(
  history: HistoryEntry[],
  locale: Locale,
  texts: { today: string; yesterday: string },
  now?: number,
) {
  const today = new Date(now ?? Date.now());
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const name = (date: Date) => {
    if (date.toDateString() === today.toDateString()) {
      return texts.today;
    }

    if (date.toDateString() === yesterday.toDateString()) {
      return texts.yesterday;
    }

    return date.toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
    });
  };
  const groups: { day: string; entries: HistoryEntry[] }[] = [];

  for (const entry of history) {
    const day = name(new Date(entry.endedAt));
    const last = groups.at(-1);

    if (last?.day === day) {
      last.entries.push(entry);
    } else {
      groups.push({ day, entries: [entry] });
    }
  }

  return groups;
}
