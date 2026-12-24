import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import type { PaneStatus } from '@/utils/workspace';

import cx from 'classnames';

/** Filled while connected, a ring otherwise, so the state doesn't depend on color. */
export default function StatusDot({ status }: { status: PaneStatus }) {
  // hooks
  const { t } = useI18n();

  return (
    <span
      role="img"
      aria-label={t.terminal.status[status]}
      title={t.terminal.status[status]}
      className={cx(
        'size-2 flex-none rounded-full',
        status === 'connected' ? 'bg-success' : 'border-muted border-[1.5px]',
      )}
    />
  );
}
