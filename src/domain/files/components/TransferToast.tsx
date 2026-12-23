import type { Transfer } from '@/domain/files/apis/transfers.dto';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { errorMessage } from '@/utils/errorMessage';
import { isOver, percent, progressText } from '@/utils/transfers';

interface TransferToastProps {
  transfer: Transfer;
  onCancel: () => void;
  onRetry: () => void;
  onReveal: () => void;
  /** Shows the waiting question. */
  onAsk: () => void;
  onDismiss: () => void;
}

const SMALL = 'px-2.5! py-1! text-xs';

/** One transfer. The caller decides when it goes away. */
export default function TransferToast({ transfer, onCancel, onRetry, onReveal, onAsk, onDismiss }: TransferToastProps) {
  // hooks
  const { t, locale } = useI18n();

  // handle
  const { name, hostName, status, failures, failedFiles, skippedFiles, skippedLinks } = transfer;
  const isUpload = transfer.direction === 'upload';
  const progress = transfer.question ? t.files.needsAnswer : progressText(transfer, locale, t.files);
  const reason = (code: string) => errorMessage({ code, message: '' }, t.errors);
  const notes = [
    skippedFiles > 0 && t.files.skippedFiles(skippedFiles),
    skippedLinks > 0 && t.files.skippedLinks(skippedLinks),
  ].filter(Boolean);

  return (
    <li className="border-base-300 bg-card enter-right pointer-events-auto rounded-xl border py-2.5 pr-2 pl-3.5 shadow-xl">
      <div className="flex items-center gap-2.5">
        <span role="img" aria-label={isUpload ? t.files.uploading : t.files.downloading} className="text-muted">
          <Icon name={isUpload ? 'upload' : 'download'} />
        </span>
        <div className="min-w-0 flex-1">
          <b className="block truncate font-semibold" title={name}>
            {name}
          </b>
          <span className="text-muted block truncate text-xs" title={hostName}>
            {hostName}
          </span>
        </div>
        {status === 'done' && transfer.localPath !== undefined && (
          <IconButton icon="folder" label={t.files.reveal(name)} onClick={onReveal} />
        )}
        {isOver(transfer) ? (
          <IconButton icon="close" label={t.files.dismiss(name)} onClick={onDismiss} />
        ) : (
          <IconButton icon="close" label={t.files.cancelTransfer(name)} onClick={onCancel} />
        )}
      </div>
      {!isOver(transfer) && (
        <progress
          aria-label={name}
          max={100}
          value={percent(transfer)}
          className="bg-subtle [&::-webkit-progress-value]:bg-primary mt-2 block h-1.5 w-full appearance-none overflow-hidden rounded-full pr-1.5 [&::-webkit-progress-bar]:bg-transparent"
        />
      )}
      <div className="mt-1.5 flex min-h-6 items-center gap-2 pr-1.5 text-xs">
        {isOver(transfer) ? (
          <p role="status" className="min-w-0 flex-1">
            {status === 'done' && <span className="text-success">{t.files.done}</span>}
            {status === 'cancelled' && t.files.cancelled}
            {status === 'failed' && (
              <span className="text-error">
                {transfer.isFolder ? t.files.failedFiles(failedFiles) : reason(failures[0]?.code)}
              </span>
            )}
            {notes.length > 0 && <span className="text-muted"> · {notes.join(', ')}</span>}
          </p>
        ) : (
          <p className="min-w-0 flex-1 truncate tabular-nums" title={progress}>
            {progress}
          </p>
        )}
        {transfer.question && (
          <Button className={SMALL} onClick={onAsk}>
            {t.files.answer}
          </Button>
        )}
        {status === 'failed' && (
          <Button icon="redo" className={SMALL} onClick={onRetry}>
            {t.files.retry}
          </Button>
        )}
      </div>
      {status === 'failed' && transfer.isFolder && (
        <details className="mt-1 text-xs">
          <summary className="w-fit cursor-pointer rounded-md">{t.files.showFailed}</summary>
          <ul className="mt-1 flex max-h-32 flex-col gap-0.5 overflow-y-auto">
            {failures.map((failure, i) => (
              <li key={i} className="break-all select-text">
                <span className="font-mono">{failure.path}</span>{' '}
                <span className="text-error">{reason(failure.code)}</span>
              </li>
            ))}
            {failedFiles > failures.length && <li>{t.files.more(failedFiles - failures.length)}</li>}
          </ul>
        </details>
      )}
    </li>
  );
}
