import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

interface EditorPanelProps {
  title: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  onSubmit: () => void;
  onClose: () => void;
}

/** Right-side form of a vault list. */
export default function EditorPanel({ title, children, footer, onSubmit, onClose }: EditorPanelProps) {
  // hooks
  const { t } = useI18n();

  return (
    <form
      aria-label={title}
      className="enter-right bg-card flex w-85 flex-none flex-col overflow-hidden rounded-xl"
      onSubmit={(e) => {
        const form = e.currentTarget;

        e.preventDefault();
        onSubmit();
        // After the errors render: the first one is read out with its field.
        setTimeout(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          // Otherwise Chromium treats the key as a close request for the question it opens.
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className="border-divider flex h-11 flex-none items-center border-b pr-2 pl-4">
        <h2 className="flex-1 font-semibold">{title}</h2>
        <IconButton icon="close" label={t.common.close} onClick={onClose} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">{children}</div>
      <div className="border-divider flex flex-none items-center gap-1 border-t p-3">{footer}</div>
    </form>
  );
}
