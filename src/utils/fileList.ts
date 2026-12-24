import type { FileEntry } from '@/domain/files/apis/files.dto';
import type { Locale } from '@/shared/i18n/locale';

export type FileSort = 'name' | 'modified' | 'size';

interface FileFilter {
  sort: FileSort;
  desc: boolean;
  hidden: boolean;
  query: string;
}

// Not the system's language: the same folder looks the same everywhere.
const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** macOS may store "한" as separate letters. */
const plain = (text: string) => text.normalize('NFC').toLowerCase();

/** The entries to show: folders first, "a2" before "a10". */
export function visibleFiles(entries: FileEntry[], { sort, desc, hidden, query }: FileFilter): FileEntry[] {
  const text = plain(query.trim());
  const sign = desc ? -1 : 1;

  return entries
    .filter((e) => (hidden || !e.isHidden) && plain(e.name).includes(text))
    .sort((a, b) => {
      const folders = Number(b.leadsToFolder) - Number(a.leadsToFolder);
      const name = byName.compare(a.name, b.name);

      if (folders || sort === 'name') {
        return folders || name * sign;
      }

      // The size of a folder isn't shown.
      const order = sort === 'modified' ? (a.modified ?? 0) - (b.modified ?? 0) : a.leadsToFolder ? 0 : a.size - b.size;

      return order * sign || name;
    });
}

const UNITS = ['KB', 'MB', 'GB', 'TB'];

export function formatSize(bytes: number, locale: Locale) {
  if (bytes < 1024) {
    return `${bytes.toLocaleString(locale)} B`;
  }

  let value = bytes / 1024;
  let unit = 0;

  // 1023.96 KB would read "1,024.0 KB".
  while (value >= 1023.95 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }

  return `${value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${UNITS[unit]}`;
}

/** The time within this year, the year otherwise. */
export function formatModified(modified: number | undefined, locale: Locale, now?: number) {
  if (modified === undefined) {
    return '';
  }

  const date = new Date(modified);
  const isThisYear = date.getFullYear() === new Date(now ?? Date.now()).getFullYear();

  return date.toLocaleString(
    locale,
    isThisYear
      ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
      : { year: 'numeric', month: 'short', day: 'numeric' },
  );
}
