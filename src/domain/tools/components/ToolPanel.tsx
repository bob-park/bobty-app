import type { AppError } from '@/shared/api/common.dto';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { errorMessage } from '@/utils/errorMessage';

interface ToolPanelProps {
  title: React.ReactNode;
  /** Buttons in the header. */
  actions?: React.ReactNode;
  /** Below the header, also while the content is missing. */
  toolbar?: React.ReactNode;
  isConnected: boolean;
  /** Of the last try. The old content stays below it. */
  error?: AppError | null;
  onRetry?: () => void;
  /** Missing until the first answer. */
  children?: React.ReactNode;
}

/** The frame of every tool, and what it shows instead of its content. */
export default function ToolPanel({ title, actions, toolbar, isConnected, error, onRetry, children }: ToolPanelProps) {
  // hooks
  const { t } = useI18n();

  // handle
  let notice: React.ReactNode;

  if (!isConnected) {
    notice = <p>{t.tools.notConnected}</p>;
  } else if (!children && error) {
    notice = (
      <>
        <p role="alert">{errorMessage(error, t.errors)}</p>
        {error.code !== 'NOT_LINUX' && onRetry && (
          <Button icon="redo" onClick={onRetry}>
            {t.tools.retry}
          </Button>
        )}
      </>
    );
  } else if (!children) {
    notice = <p role="status">{t.tools.loading}</p>;
  }

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="border-divider flex h-11 flex-none items-center gap-2 border-b pr-2 pl-3.5">
        <h2 className="min-w-0 flex-1 truncate font-semibold">{title}</h2>
        {isConnected && actions}
      </header>
      {isConnected && toolbar}
      {!notice && error && (
        <p role="status" className="text-error border-divider flex-none border-b px-3.5 py-2 text-xs">
          {errorMessage(error, t.errors)}
        </p>
      )}
      {notice ? (
        <div className="text-muted grid flex-1 place-content-center justify-items-center gap-3 p-6 text-center">
          {notice}
        </div>
      ) : (
        children
      )}
    </section>
  );
}
