import { useEffect, useState } from 'react';

import call from '@/shared/api';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

import { listen } from '@tauri-apps/api/event';

/** Asked by Rust when a quit or an update would stop transfers. */
export default function QuitDialog() {
  // state
  const [running, setRunning] = useState<number>();

  // hooks
  const { t } = useI18n();

  // useEffect
  useEffect(() => {
    const unlisten = listen<number>('app://confirm-quit', ({ payload }) => setRunning(payload));

    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  // handle
  const handleAnswer = (quit: boolean) => {
    setRunning(undefined);
    void call('answer_quit', { quit });
  };

  return (
    running !== undefined && (
      <ConfirmDialog
        title={t.main.stopTransfers}
        confirmLabel={t.main.stopAndQuit}
        danger
        onConfirm={() => handleAnswer(true)}
        onClose={() => handleAnswer(false)}
      >
        {t.main.stopTransfersBody(running)}
      </ConfirmDialog>
    )
  );
}
