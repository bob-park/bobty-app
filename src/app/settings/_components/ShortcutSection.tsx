import { useState } from 'react';

import ShortcutRecorder from '@/app/settings/_components/ShortcutRecorder';
import { useShortcutPrefs, useShortcutsUpdate } from '@/domain/settings/queries/settings';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { platform } from '@/utils/platform';
import type { ActionId, Combo } from '@/utils/shortcuts';
import { ACTIONS, assignShortcut, checkCombo, defaultShortcut, findConflict, formatCombo } from '@/utils/shortcuts';

interface Notice {
  action: ActionId;
  combo: Combo;
  kind: 'noModifier' | 'reserved' | 'warnCtrlLetter' | 'conflict';
}

export default function ShortcutSection() {
  // state
  const [recording, setRecording] = useState<ActionId>();
  const [notice, setNotice] = useState<Notice>();

  // hooks
  const { t } = useI18n();

  // queries
  const { overrides, shortcuts } = useShortcutPrefs();
  const { updateShortcuts } = useShortcutsUpdate();

  // handle
  const handleAssign = (action: ActionId, combo?: Combo) => {
    setNotice(undefined);
    updateShortcuts(assignShortcut(platform, overrides, action, combo));
  };
  const handleRecord = (action: ActionId, combo: Combo) => {
    const result = checkCombo(platform, action, combo);

    setRecording(undefined);

    if (result === 'noModifier' || result === 'reserved') {
      setNotice({ action, combo, kind: result });
    } else if (findConflict(shortcuts, action, combo)) {
      setNotice({ action, combo, kind: 'conflict' });
    } else {
      handleAssign(action, combo);

      if (result === 'warnCtrlLetter') {
        setNotice({ action, combo, kind: result });
      }
    }
  };
  const noticeText = ({ action, combo, kind }: Notice) => {
    const keys = formatCombo(platform, combo);
    const other = findConflict(shortcuts, action, combo);

    return kind === 'conflict'
      ? t.shortcuts.conflict(keys, other ? t.shortcuts.actions[other] : '')
      : t.shortcuts[kind](keys);
  };

  return (
    <>
      <p className="text-muted mb-1 text-xs">{t.shortcuts.hint}</p>
      <ul>
        {ACTIONS.map((action) => (
          <li key={action} className="border-divider border-b py-2 last:border-b-0">
            <div className="flex items-center gap-1">
              <span className="min-w-0 flex-1">{t.shortcuts.actions[action]}</span>
              {action in overrides && (
                <IconButton
                  icon="redo"
                  label={t.shortcuts.reset(t.shortcuts.actions[action])}
                  onClick={() => handleRecord(action, defaultShortcut(platform, action))}
                />
              )}
              {shortcuts[action] && (
                <IconButton
                  icon="close"
                  label={t.shortcuts.remove(t.shortcuts.actions[action])}
                  onClick={() => handleAssign(action)}
                />
              )}
              <ShortcutRecorder
                label={t.shortcuts.actions[action]}
                combo={shortcuts[action]}
                isRecording={recording === action}
                onRecordingChange={(isRecording) => {
                  setNotice(undefined);
                  setRecording(isRecording ? action : undefined);
                }}
                onRecord={(combo) => handleRecord(action, combo)}
              />
            </div>
            {notice?.action === action && (
              <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2 text-xs">
                <p
                  role="alert"
                  className={notice.kind === 'warnCtrlLetter' ? 'text-muted flex-1' : 'text-error flex-1'}
                >
                  {noticeText(notice)}
                </p>
                {notice.kind === 'conflict' && (
                  <>
                    <Button variant="ghost" onClick={() => setNotice(undefined)}>
                      {t.common.cancel}
                    </Button>
                    <Button onClick={() => handleAssign(action, notice.combo)}>{t.shortcuts.move}</Button>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="flex justify-end py-3">
        <Button
          icon="redo"
          disabled={Object.keys(overrides).length === 0}
          onClick={() => {
            setNotice(undefined);
            updateShortcuts({});
          }}
        >
          {t.shortcuts.resetAll}
        </Button>
      </div>
    </>
  );
}
