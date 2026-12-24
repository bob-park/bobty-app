import Icon from '@/shared/components/icons/Icon';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

import cx from 'classnames';

interface SyncStepProps {
  number: number;
  title: string;
  state: 'open' | 'done' | 'waiting';
  /** Under the title of a finished step. */
  detail?: string;
  change?: { id: string; label: string; onClick: () => void };
  children?: React.ReactNode;
}

/** One line of the setup. The open one holds its form. */
export default function SyncStep({ number, title, state, detail, change, children }: SyncStepProps) {
  // hooks
  const { t } = useI18n();

  return (
    <li className="border-divider flex gap-3 border-b py-3 last:border-b-0">
      <span
        className={cx(
          'grid size-5.5 flex-none place-items-center rounded-full text-xs font-semibold',
          state === 'waiting' ? 'border-base-300 text-muted border' : 'bg-primary text-primary-content',
        )}
        aria-current={state === 'open' ? 'step' : undefined}
      >
        {state === 'done' ? <Icon name="check" /> : number}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-5.5 items-center justify-between gap-3">
          <div>
            <h2 className={cx('font-semibold', state === 'waiting' && 'text-muted')}>{title}</h2>
            {state === 'done' && <p className="text-muted text-[11px]">{detail}</p>}
          </div>
          {change && state === 'done' && (
            <Button id={change.id} aria-label={change.label} onClick={change.onClick}>
              {t.sync.change}
            </Button>
          )}
        </div>
        {state === 'open' && children}
      </div>
    </li>
  );
}
