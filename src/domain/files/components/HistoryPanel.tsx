import { memo, useState } from 'react';

import type { HistoryEntry } from '@/domain/files/apis/history.dto';
import { useHistoryActions, useTransferHistory } from '@/domain/files/queries/history';
import { useTransferStart } from '@/domain/files/queries/transfers';
import { useHosts } from '@/domain/vault/queries/hosts';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { errorMessage } from '@/utils/errorMessage';
import { groupByDay, historySize } from '@/utils/transferHistory';

import cx from 'classnames';

interface HistoryPanelProps {
  /** The server of the right pane, while it is connected. */
  connectedHostId?: string;
}

/**
 * Transfers that ended, right of the panes. `TransferToasts` makes room for its width.
 * Memoized: the screen around it renders on every selection and drag.
 */
export default memo(function HistoryPanel({ connectedHostId }: HistoryPanelProps) {
  // state
  const [isClearing, setIsClearing] = useState(false);

  // store
  const toggleHistory = useStore((s) => s.toggleHistory);

  // hooks
  const { t, locale } = useI18n();

  // queries
  const { history, error } = useTransferHistory();
  const { clear, reveal } = useHistoryActions();
  const { startTransfer } = useTransferStart();
  const { hosts, isLoading } = useHosts();

  // handle
  const whyNoRetry = ({ hostId, hostName }: HistoryEntry) => {
    if (!isLoading && !hosts.some((host) => host.id === hostId)) {
      return t.files.deletedHostRetry;
    }

    return hostId === connectedHostId ? undefined : t.files.connectToRetry(hostName);
  };

  return (
    <aside
      aria-label={t.files.history}
      className="bg-card enter-right flex w-80 flex-none flex-col overflow-hidden rounded-xl"
    >
      <header className="border-divider flex h-11 flex-none items-center gap-0.5 border-b pr-2 pl-3.5">
        <h2 className="min-w-0 flex-1 truncate font-semibold">{t.files.history}</h2>
        <IconButton
          icon="trash"
          label={t.files.clearHistory}
          disabled={!history?.length}
          onClick={() => setIsClearing(true)}
        />
        <IconButton icon="close" label={t.files.hideHistory} onClick={toggleHistory} />
      </header>
      {history?.length ? (
        // Focusable, so that the keyboard can scroll rows without buttons.
        <div
          tabIndex={0}
          role="group"
          aria-label={t.files.history}
          className="min-h-0 flex-1 overflow-y-auto rounded-b-xl pb-2 -outline-offset-2"
        >
          {groupByDay(history, locale, t.files).map(({ day, entries }) => (
            <section key={day}>
              <h3 className="text-muted px-3.5 pt-3 pb-1 text-xs font-semibold">{day}</h3>
              <ul className="divide-divider divide-y">
                {entries.map((entry) => (
                  <HistoryRow
                    key={entry.id}
                    entry={entry}
                    whyNoRetry={whyNoRetry(entry)}
                    onRetry={() =>
                      startTransfer({
                        hostId: entry.hostId,
                        direction: entry.direction,
                        sources: [entry.source],
                        folder: entry.folder,
                      })
                    }
                    onReveal={() => reveal(entry.id)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <p
          role={error ? 'alert' : 'status'}
          className={cx('m-auto p-6 text-center', error ? 'text-error' : 'text-muted')}
        >
          {error ? errorMessage(error, t.errors) : history ? t.files.noHistory : t.files.loading}
        </p>
      )}
      {isClearing && (
        <ConfirmDialog
          title={t.files.clearHistoryTitle}
          confirmLabel={t.files.clearHistory}
          icon="trash"
          danger
          onConfirm={() => {
            clear();
            setIsClearing(false);
          }}
          onClose={() => setIsClearing(false)}
        >
          <p>{t.files.clearHistoryBody}</p>
        </ConfirmDialog>
      )}
    </aside>
  );
});

interface HistoryRowProps {
  entry: HistoryEntry;
  /** Why the retry is off. */
  whyNoRetry?: string;
  onRetry: () => void;
  onReveal: () => void;
}

function HistoryRow({ entry, whyNoRetry, onRetry, onReveal }: HistoryRowProps) {
  // hooks
  const { t, locale } = useI18n();

  // handle
  const { name, hostName, status, failedFiles, skippedFiles, skippedLinks } = entry;
  const isUpload = entry.direction === 'upload';
  const where = `${hostName} · ${entry.shownFolder}`;
  const reason = errorMessage({ code: entry.code ?? '', message: '' }, t.errors);
  const notes = [
    historySize(entry, locale),
    skippedFiles > 0 && t.files.skippedFiles(skippedFiles),
    skippedLinks > 0 && t.files.skippedLinks(skippedLinks),
  ].filter(Boolean);

  return (
    <li className="flex gap-2.5 py-2 pr-2 pl-3.5">
      <span role="img" aria-label={isUpload ? t.files.uploading : t.files.downloading} className="text-muted pt-0.5">
        <Icon name={isUpload ? 'upload' : 'download'} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate" title={name}>
            {name}
          </span>
          <time dateTime={new Date(entry.endedAt).toISOString()} className="text-muted flex-none text-xs tabular-nums">
            {new Date(entry.endedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
          </time>
        </div>
        <p className="text-muted truncate text-xs" title={where}>
          {where}
        </p>
        <p className="text-xs tabular-nums">
          {status === 'done' && <span className="text-success">{t.files.done}</span>}
          {status === 'cancelled' && t.files.cancelled}
          {status === 'failed' && (
            <span className="text-error">{entry.isFolder ? t.files.failedFiles(failedFiles) : reason}</span>
          )}
          {notes.length > 0 && <span className="text-muted"> · {notes.join(' · ')}</span>}
        </p>
        {status === 'failed' && entry.isFolder && entry.code && (
          <p className="text-muted text-xs">{failedFiles > 1 ? t.files.firstReason(reason) : reason}</p>
        )}
      </div>
      {status === 'done' && entry.localPath !== undefined && (
        <IconButton icon="folder" label={t.files.reveal(name)} onClick={onReveal} />
      )}
      {status === 'failed' && (
        <IconButton
          icon="redo"
          label={t.files.retryTransfer(name)}
          tip={whyNoRetry}
          disabled={!!whyNoRetry}
          onClick={onRetry}
        />
      )}
    </li>
  );
}
