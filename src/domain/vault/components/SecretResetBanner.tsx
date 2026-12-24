import { useState } from 'react';

import { useSecretsReset } from '@/domain/vault/queries/hosts';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';

/** Shown when the encryption key in the OS keychain is gone or no longer fits the saved secrets. */
export default function SecretResetBanner() {
  // state
  const [isAsking, setIsAsking] = useState(false);

  // store
  const dismissError = useStore((s) => s.dismissError);

  // hooks
  const { t } = useI18n();

  // queries
  const { resetSecrets } = useSecretsReset({
    onSuccess: () => {
      setIsAsking(false);
      dismissError();
    },
  });

  return (
    <div role="alert" className="bg-error/12 mb-4 flex items-center gap-3 rounded-xl px-4 py-3">
      <p className="min-w-0 flex-1">
        <b className="text-error block font-semibold">{t.errors.SECRET_UNREADABLE}</b>
        {t.vault.resetBody}
      </p>
      <Button variant="ghost" onClick={dismissError}>
        {t.errors.dismiss}
      </Button>
      <Button variant="danger" icon="trash" onClick={() => setIsAsking(true)}>
        {t.vault.reset}
      </Button>
      {isAsking && (
        <ConfirmDialog
          title={t.vault.resetTitle}
          confirmLabel={t.vault.reset}
          icon="trash"
          danger
          onConfirm={() => resetSecrets(undefined)}
          onClose={() => setIsAsking(false)}
        >
          {t.vault.resetConfirm}
        </ConfirmDialog>
      )}
    </div>
  );
}
