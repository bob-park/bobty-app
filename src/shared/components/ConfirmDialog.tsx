import { useEffect, useId, useRef } from 'react';

import type { IconName } from '@/shared/components/icons/Icon';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

interface ConfirmDialogProps {
  title: string;
  confirmLabel: string;
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
  onConfirm: () => void;
  onClose: () => void;
}

/** Modal question. Render it only while open. `children` may hold form fields. */
export default function ConfirmDialog({
  title,
  confirmLabel,
  icon,
  danger,
  disabled,
  children,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  // ref
  const dialog = useRef<HTMLDialogElement>(null);

  // hooks
  const { t } = useI18n();
  const titleId = useId();

  // useEffect
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  // handle
  const handleSubmit = (e: React.SyntheticEvent) => {
    e.preventDefault();

    if (!disabled) {
      onConfirm();
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="border-base-300 bg-card text-base-content m-auto w-100 max-w-[90vw] rounded-2xl border p-5 shadow-xl backdrop:bg-black/40"
      onClose={onClose}
    >
      <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
        <h2 id={titleId} className="text-[15px] font-semibold break-words">
          {title}
        </h2>
        {children && <div className="text-muted break-words">{children}</div>}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} icon={icon} disabled={disabled}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
