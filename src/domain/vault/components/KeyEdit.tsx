import { useEffect, useRef, useState } from 'react';

import type { SecretInput } from '@/domain/vault/apis/hosts.dto';
import { pickKeyFile, revealKeySecret } from '@/domain/vault/apis/keys';
import type { Key, KeyUpdate } from '@/domain/vault/apis/keys.dto';
import EditorPanel from '@/domain/vault/components/EditorPanel';
import SavedSecretField from '@/domain/vault/components/SavedSecretField';
import { useHosts } from '@/domain/vault/queries/hosts';
import { useKeyUpdate, useKeyUpdateCheck } from '@/domain/vault/queries/keys';
import type { AppError } from '@/shared/api/common.dto';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import TextField from '@/shared/components/form/TextField';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { errorMessage } from '@/utils/errorMessage';
import { keyUpdate } from '@/utils/keyUpdate';

/** Shown at the private key. Other errors not about the passphrase go to `ErrorAlert`. */
const KEY_ERRORS = ['KEY_INVALID', 'IO'];

interface KeyEditProps {
  /** The key as it was when editing started. */
  value: Key;
  onDirty: () => void;
  onSaved: (key: Key) => void;
  /** Cancel, × and Escape: back to the key's details. */
  onCancel: () => void;
}

/** Edits a saved key. Mount it with a `key` per edit: the form starts from the props once. */
export default function KeyEdit({ value, onDirty, onSaved, onCancel }: KeyEditProps) {
  // ref
  const passphraseInput = useRef<HTMLInputElement>(null);
  // The update that was checked: the form can change while the check runs.
  const submitted = useRef<KeyUpdate>(undefined);

  // state
  const [name, setName] = useState(value.name);
  const [privateKey, setPrivateKey] = useState<SecretInput>(
    value.hasPrivateKey ? { action: 'keep' } : { action: 'set', value: '' },
  );
  const [path, setPath] = useState<string>();
  const [passphrase, setPassphrase] = useState<SecretInput>(
    value.hasPassphrase ? { action: 'keep' } : { action: 'set', value: '' },
  );
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<AppError>();
  const [isConfirming, setIsConfirming] = useState(false);

  // store
  const isShown = useStore((s) => s.activeTab === 'vault' && s.vaultSection === 'keys');
  const showError = useStore((s) => s.showError);

  // hooks
  const { t } = useI18n();

  // queries
  const { hosts } = useHosts();
  const { updateKey, isLoading: isSaving } = useKeyUpdate({
    onSuccess: onSaved,
    onError: (err) => handleError(err),
  });
  const { checkKeyUpdate, isLoading: isChecking } = useKeyUpdateCheck({
    onSuccess: (changes) => {
      if (changes && users.length > 0) {
        setIsConfirming(true);
      } else if (submitted.current) {
        updateKey(submitted.current);
      }
    },
    onError: (err) => handleError(err),
  });

  // useEffect
  useEffect(() => {
    if (error?.code.startsWith('KEY_PASSPHRASE_')) {
      passphraseInput.current?.focus();
    }
  }, [error]);

  // handle
  const users = hosts.filter((h) => h.authKind === 'key' && h.keyId === value.id);
  const result = keyUpdate(value, { name, privateKey, path, passphrase });
  const isBusy = isSaving || isChecking;
  const text = error && errorMessage(error, t.errors);
  const keyError =
    showErrors && result.missing.includes('privateKey')
      ? t.vault.required
      : error && KEY_ERRORS.includes(error.code)
        ? text
        : undefined;
  const handleError = (err: AppError) =>
    err.code.startsWith('KEY_PASSPHRASE_') || KEY_ERRORS.includes(err.code) ? setError(err) : showError(err);
  const handlePick = async () => {
    const picked = await pickKeyFile();

    if (picked) {
      onDirty();
      setError(undefined);
      setPath(picked);
    }
  };
  const handleSubmit = () => {
    setShowErrors(true);
    setError(undefined);

    if (result.missing.length > 0 || isBusy) {
      return;
    }

    if (result.nameOnly) {
      updateKey(result.update);
    } else {
      submitted.current = result.update;
      checkKeyUpdate(result.update);
    }
  };

  return (
    <>
      <EditorPanel
        title={t.vault.editKey}
        onSubmit={handleSubmit}
        onClose={onCancel}
        footer={
          <>
            <span className="flex-1" />
            <Button variant="ghost" onClick={onCancel}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="primary" disabled={isBusy}>
              {t.common.save}
            </Button>
          </>
        }
      >
        <TextField
          label={t.vault.name}
          value={name}
          autoFocus
          error={showErrors && result.missing.includes('name') ? t.vault.required : undefined}
          onChange={(typed) => {
            onDirty();
            setName(typed);
          }}
        />
        {path ? (
          <div>
            <span className="mb-1.5 block text-xs font-medium">{t.vault.privateKey}</span>
            <p className="font-mono text-xs break-all">{path}</p>
            {keyError && (
              <p role="alert" className="text-error mt-1 text-xs">
                {keyError}
              </p>
            )}
            <Button variant="ghost" icon="redo" className="mt-1.5 -ml-2" onClick={() => setPath(undefined)}>
              {t.vault.useStoredKey}
            </Button>
          </div>
        ) : (
          <div>
            <SavedSecretField
              // The key forgets a loaded value when the keys are hidden without unmounting this.
              key={String(isShown)}
              multiline
              label={t.vault.privateKey}
              error={keyError}
              hasSaved={value.hasPrivateKey}
              load={() => revealKeySecret(value.id, 'privateKey')}
              value={privateKey}
              onChange={(typed) => {
                onDirty();
                setPrivateKey(typed);
              }}
            />
            <Button icon="file" className="mt-1.5" onClick={handlePick}>
              {t.vault.chooseFile}
            </Button>
          </div>
        )}
        {result.asksPassphrase && (
          <SavedSecretField
            key={String(isShown)}
            ref={passphraseInput}
            label={t.vault.passphrase}
            hint={t.vault.keyPassphraseHint}
            error={error?.code.startsWith('KEY_PASSPHRASE_') ? text : undefined}
            hasSaved={value.hasPassphrase}
            load={() => revealKeySecret(value.id, 'passphrase')}
            value={passphrase}
            onChange={(typed) => {
              onDirty();
              setPassphrase(typed);
            }}
          />
        )}
      </EditorPanel>
      {isConfirming && (
        <ConfirmDialog
          title={t.vault.replaceKeyTitle}
          confirmLabel={t.vault.replaceKey}
          onConfirm={() => {
            setIsConfirming(false);

            if (submitted.current) {
              updateKey(submitted.current);
            }
          }}
          onClose={() => setIsConfirming(false)}
        >
          {t.vault.replaceKeyBody}
          <ul className="text-base-content mt-2 max-h-40 list-disc overflow-y-auto pl-5">
            {users.map((host) => (
              <li key={host.id}>{host.name}</li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
    </>
  );
}
