import type { Transfer } from '@/domain/files/apis/transfers.dto';
import type { Locale } from '@/shared/i18n/locale';

import { formatSize } from './fileList.ts';

interface ProgressTexts {
  waiting: string;
  scanning: (files: number) => string;
  fileCount: (done: number, total: number) => string;
}

export function isOver({ status }: Transfer) {
  return status === 'done' || status === 'failed' || status === 'cancelled';
}

/** Nothing to do or to learn: it may go away by itself. */
export function isBrief({ status, skippedLinks }: Transfer) {
  return status === 'cancelled' || (status === 'done' && skippedLinks === 0);
}

export function percent({ status, doneBytes, totalBytes, doneFiles, totalFiles }: Transfer) {
  if (status === 'done') {
    return 100;
  }

  // Empty files have no bytes to count.
  const [done, total] = totalBytes ? [doneBytes, totalBytes] : [doneFiles, totalFiles];

  return total ? Math.min(100, Math.floor((done / total) * 100)) : 0;
}

/** For a transfer that isn't over. */
export function progressText(t: Transfer, locale: Locale, texts: ProgressTexts) {
  if (t.status === 'waiting') {
    return texts.waiting;
  }

  if (t.status === 'scanning') {
    return texts.scanning(t.totalFiles);
  }

  const sent = `${percent(t)}% · ${formatSize(t.doneBytes, locale)} / ${formatSize(t.totalBytes, locale)}`;

  return t.isFolder
    ? `${texts.fileCount(t.doneFiles, t.totalFiles)} · ${sent}`
    : `${sent} · ${formatSize(Math.round(t.bytesPerSecond), locale)}/s`;
}

/** For the SFTP tab. */
export function badge(transfers: Transfer[]) {
  return { running: transfers.filter((t) => !isOver(t)).length, asking: transfers.some((t) => t.question) };
}

/** The transfer whose question is shown: the one the user `asked` for, else the first not put off. */
export function nextQuestion(transfers: Transfer[], putOff: number[], asked?: number) {
  const waiting = transfers.filter((t) => t.question);

  return waiting.find((t) => t.id === asked) ?? waiting.find((t) => t.question && !putOff.includes(t.question.id));
}

const ORDER = { running: 1, scanning: 1, waiting: 2, failed: 3, cancelled: 4, done: 4 };

/** What needs attention first, then the newest of what is over. */
export function shownTransfers(transfers: Transfer[], limit: number) {
  const order = (t: Transfer) => (t.question ? 0 : ORDER[t.status]);

  return [...transfers].sort((a, b) => order(a) - order(b) || (isOver(a) ? b.id - a.id : a.id - b.id)).slice(0, limit);
}

interface PaneRect {
  side: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The pane under a position, which has `ratio` pixels per CSS pixel. */
export function dropPane(rects: PaneRect[], x: number, y: number, ratio: number) {
  const [left, top] = [x / ratio, y / ratio];

  return rects.find((r) => left >= r.left && left < r.right && top >= r.top && top < r.bottom)?.side;
}
