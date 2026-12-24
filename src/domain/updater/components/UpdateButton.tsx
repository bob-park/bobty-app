import { useEffect, useId, useRef, useState } from 'react';

import { useUpdateInstall, useUpdateStatus } from '@/domain/updater/queries/updater';
import Popover from '@/shared/components/Popover';
import Icon from '@/shared/components/icons/Icon';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

import { getVersion } from '@tauri-apps/api/app';

/** In the title bar, only while a new version is downloaded and ready. */
export default function UpdateButton() {
  // ref
  const button = useRef<HTMLButtonElement>(null);
  const buttons = useRef<HTMLDivElement>(null);

  // state
  const [isOpen, setIsOpen] = useState(false);
  const [version, setVersion] = useState('');

  // hooks
  const { t } = useI18n();
  const id = useId();

  // queries
  const { status } = useUpdateStatus();
  const { installUpdate, isLoading } = useUpdateInstall();

  // useEffect
  useEffect(() => {
    void getVersion().then(setVersion);
  }, []);

  useEffect(() => {
    if (isOpen) {
      buttons.current?.querySelector('button')?.focus();
    }
  }, [isOpen]);

  // handle
  const handleClose = () => {
    setIsOpen(false);
    button.current?.focus();
  };

  if (status.status !== 'ready') {
    return null;
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className="enter-fade bg-primary text-primary-content hover:bg-primary/85 flex h-7 flex-none cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
        onClick={() => setIsOpen(!isOpen)}
      >
        <Icon name="download" />
        {t.updates.button}
      </button>
      {isOpen && (
        <Popover
          role="dialog"
          aria-labelledby={id}
          anchor={button}
          className="w-76 p-4"
          onClose={() => setIsOpen(false)}
          onKeyDown={(e) => e.key === 'Escape' && handleClose()}
        >
          <h2 id={id} className="font-semibold">
            {t.updates.readyTitle(status.version)}
          </h2>
          <p className="text-muted mt-1.5 mb-3.5">{t.updates.readyBody(version)}</p>
          <div ref={buttons} className="flex justify-end gap-2">
            <Button variant="ghost" onClick={handleClose}>
              {t.updates.later}
            </Button>
            <Button
              variant="primary"
              disabled={isLoading}
              onClick={() => {
                setIsOpen(false);
                installUpdate();
              }}
            >
              {t.updates.restart}
            </Button>
          </div>
        </Popover>
      )}
    </>
  );
}
