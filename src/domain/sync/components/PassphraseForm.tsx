import { useEffect, useRef, useState } from 'react';

import type { VaultCounts } from '@/domain/sync/apis/sync.dto';
import { useSyncPassphraseUpdate, useSyncStart, useVaultImport, useVaultUnlock } from '@/domain/sync/queries/sync';
import type { AppError } from '@/shared/api/common.dto';
import TextField from '@/shared/components/form/TextField';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { errorMessage } from '@/utils/errorMessage';
import { checkPassphrase } from '@/utils/syncStatus';

interface PassphraseFormProps {
  /** `create` a Gist, `unlock` and import the one that is there, or `change` the passphrase. */
  mode: 'create' | 'unlock' | 'change';
  /** Without one, the stored token is used. */
  token?: string;
  hint?: string;
  onDone: () => void;
  /** Another device made a Gist in the meantime. */
  onExists?: () => void;
  onCancel?: () => void;
}

export default function PassphraseForm({ mode, token, hint, onDone, onExists, onCancel }: PassphraseFormProps) {
  // ref
  const input = useRef<HTMLInputElement>(null);
  const again = useRef<HTMLInputElement>(null);

  // state
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [problem, setProblem] = useState<'short' | 'different'>();
  const [error, setError] = useState<AppError>();
  const [counts, setCounts] = useState<VaultCounts>();

  // hooks
  const { t } = useI18n();

  // queries
  const { startSync, isLoading: isStarting } = useSyncStart({
    onSuccess: onDone,
    onError: (err) => (err.code === 'ALREADY_EXISTS' && onExists ? onExists() : setError(err)),
  });
  const { updateSyncPassphrase, isLoading: isChanging } = useSyncPassphraseUpdate({
    onSuccess: onDone,
    onError: setError,
  });
  const { unlockVault, isLoading: isUnlocking } = useVaultUnlock({ onSuccess: setCounts, onError: setError });
  const { importVault, isLoading: isImporting } = useVaultImport({ onSuccess: onDone, onError: setError });

  // useEffect
  useEffect(() => input.current?.focus(), []);

  // Only when it was refused: typing in the second field clears the error and must stay there.
  useEffect(() => {
    if (error) {
      input.current?.focus();
    }
  }, [error]);

  // handle
  const isBusy = isStarting || isChanging || isUnlocking || isImporting;
  const isNew = mode !== 'unlock';
  const message = error && errorMessage(error, t.errors);

  const handleChange = (set: (value: string) => void) => (value: string) => {
    set(value);
    setProblem(undefined);
    setError(undefined);
    setCounts(undefined);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (isBusy) {
      return;
    }

    if (!isNew) {
      if (counts) {
        importVault();
      } else if (first) {
        unlockVault({ token, passphrase: first });
      }

      return;
    }

    const found = checkPassphrase(first, second);

    setProblem(found);

    if (found) {
      (found === 'short' ? input : again).current?.focus();

      return;
    }

    if (mode === 'create') {
      startSync({ token, passphrase: first });
    } else {
      updateSyncPassphrase(first);
    }
  };

  return (
    <form className="mt-2.5" onSubmit={handleSubmit}>
      <TextField
        ref={input}
        secret
        label={t.sync.passphrase}
        hint={isNew ? t.sync.minLength : hint}
        error={problem === 'short' ? t.sync.tooShort : isNew ? undefined : message}
        value={first}
        readOnly={isBusy}
        onChange={handleChange(setFirst)}
      />
      {isNew && (
        <TextField
          ref={again}
          secret
          className="mt-2.5"
          label={t.sync.passphraseAgain}
          error={problem === 'different' ? t.sync.different : message}
          value={second}
          readOnly={isBusy}
          onChange={handleChange(setSecond)}
        />
      )}
      {isNew && (
        <p className="bg-subtle mt-2.5 rounded-xl px-3 py-2 break-keep">
          {mode === 'change' && `${t.sync.changeNote} `}
          <b className="font-semibold">{t.sync.noRecovery}</b>
        </p>
      )}
      {counts && (
        <div role="status" className="bg-subtle mt-2.5 rounded-xl px-3 py-2">
          <p>
            {t.sync.foundLabel} <b className="font-semibold">{t.sync.found(counts)}</b>
          </p>
          <p className="text-muted text-[11px]">{t.sync.mergeNote}</p>
        </div>
      )}
      <div className="mt-3 flex justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {t.common.cancel}
          </Button>
        )}
        <Button type="submit" variant="primary" icon={counts ? 'import' : undefined} disabled={!first || isBusy}>
          {mode === 'create'
            ? t.sync.start
            : mode === 'change'
              ? t.sync.change
              : counts
                ? t.sync.import
                : t.sync.confirm}
        </Button>
      </div>
    </form>
  );
}
