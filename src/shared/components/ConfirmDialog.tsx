import Modal from '@/shared/components/Modal';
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
  // hooks
  const { t } = useI18n();

  // handle
  const handleSubmit = () => {
    if (!disabled) {
      onConfirm();
    }
  };

  return (
    <Modal
      title={title}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} icon={icon} disabled={disabled}>
            {confirmLabel}
          </Button>
        </>
      }
      onSubmit={handleSubmit}
      onClose={onClose}
    >
      {children}
    </Modal>
  );
}
