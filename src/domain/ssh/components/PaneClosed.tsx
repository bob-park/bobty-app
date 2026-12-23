import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { errorMessage } from '@/utils/errorMessage';

interface PaneClosedProps {
  /** Missing when the shell exited by itself. */
  code?: string;
  onReconnect: () => void;
  onClose: () => void;
}

/** Below the output of a finished session, which stays readable. */
export default function PaneClosed({ code, onReconnect, onClose }: PaneClosedProps) {
  // hooks
  const { t } = useI18n();

  return (
    <div
      role="status"
      className="border-divider flex flex-none flex-wrap items-center justify-end gap-x-2 gap-y-1 border-t px-3 py-2"
    >
      <p className={code ? 'text-error min-w-40 flex-1' : 'text-muted min-w-40 flex-1'}>
        {code ? errorMessage({ code, message: '' }, t.errors) : t.terminal.ended}
        {code === 'HOST_KEY_CHANGED' && <span className="text-base-content block">{t.terminal.hostKeyChanged}</span>}
      </p>
      <Button variant="ghost" onClick={onClose}>
        {t.common.close}
      </Button>
      <Button icon="redo" onClick={onReconnect}>
        {t.terminal.reconnect}
      </Button>
    </div>
  );
}
