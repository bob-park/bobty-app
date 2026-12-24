import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { platform } from '@/utils/platform';
import type { Combo } from '@/utils/shortcuts';
import { comboFromEvent, formatCombo } from '@/utils/shortcuts';

import cx from 'classnames';

interface ShortcutRecorderProps {
  /** The action's name. */
  label: string;
  combo?: Combo;
  isRecording: boolean;
  onRecordingChange: (isRecording: boolean) => void;
  onRecord: (combo: Combo) => void;
}

/** Shows a shortcut. Click it, then press the new keys; Escape cancels. */
export default function ShortcutRecorder({
  label,
  combo,
  isRecording,
  onRecordingChange,
  onRecord,
}: ShortcutRecorderProps) {
  // hooks
  const { t } = useI18n();

  // handle
  const text = combo ? formatCombo(platform, combo) : t.shortcuts.none;
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isRecording) {
      return;
    }

    const pressed = comboFromEvent(e.nativeEvent);

    // Plain Tab still leaves the button, which cancels.
    if (pressed === 'Tab' || pressed === 'Shift+Tab') {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    if (pressed === 'Escape') {
      onRecordingChange(false);
    } else if (pressed) {
      onRecord(pressed);
    }
  };

  return (
    <button
      type="button"
      data-recording={isRecording || undefined}
      aria-label={`${label}: ${isRecording ? t.shortcuts.press : text}`}
      className={cx(
        'min-w-24 cursor-pointer rounded-lg border px-2.5 py-1.5 text-center whitespace-nowrap',
        isRecording ? 'border-primary' : 'border-base-300 hover:bg-subtle',
        (isRecording || !combo) && 'text-muted',
      )}
      onClick={(e) => {
        // WebKit doesn't focus a clicked button.
        e.currentTarget.focus();
        onRecordingChange(true);
      }}
      onBlur={() => isRecording && onRecordingChange(false)}
      onKeyDown={handleKeyDown}
    >
      {isRecording ? t.shortcuts.press : text}
    </button>
  );
}
