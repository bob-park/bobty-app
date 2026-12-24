import { useEffect, useRef, useState } from 'react';

import { pickKeyFile } from '@/domain/vault/apis/keys';
import type { Key } from '@/domain/vault/apis/keys.dto';
import EditorPanel from '@/domain/vault/components/EditorPanel';
import { useKeyGenerate, useKeyImport, useKeyUpdate } from '@/domain/vault/queries/keys';
import type { AppError } from '@/shared/api/common.dto';
import TextArea from '@/shared/components/form/TextArea';
import TextField from '@/shared/components/form/TextField';
import Button from '@/shared/components/settings/Button';
import Segmented from '@/shared/components/settings/Segmented';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { errorMessage } from '@/utils/errorMessage';

export type KeyEditorMode = { kind: 'import' } | { kind: 'generate' } | { kind: 'rename'; key: Key };

interface KeyEditorProps {
  mode: KeyEditorMode;
  onDirty: () => void;
  onClose: () => void;
}

const PASSPHRASE_ERRORS = ['KEY_PASSPHRASE_REQUIRED', 'KEY_PASSPHRASE_WRONG'];

/** Unmounting it forgets a pasted key. */
export default function KeyEditor({ mode, onDirty, onClose }: KeyEditorProps) {
  // ref
  const passphraseInput = useRef<HTMLInputElement>(null);

  // state
  const [name, setName] = useState(mode.kind === 'rename' ? mode.key.name : '');
  const [source, setSource] = useState<'file' | 'paste'>('file');
  const [path, setPath] = useState<string>();
  const [pem, setPem] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<AppError>();
  const [showErrors, setShowErrors] = useState(false);

  // hooks
  const { t } = useI18n();

  // queries
  const { importKey, isLoading: isImporting } = useKeyImport({ onSuccess: onClose, onError: setError });
  const { generateKey, isLoading: isGenerating } = useKeyGenerate({ onSuccess: onClose });
  const { updateKey, isLoading: isRenaming } = useKeyUpdate({ onSuccess: onClose, onError: setError });

  // useEffect
  useEffect(() => {
    if (error && PASSPHRASE_ERRORS.includes(error.code)) {
      passphraseInput.current?.focus();
    }
  }, [error]);

  // handle
  const isBusy = isImporting || isGenerating || isRenaming;
  const text = error && errorMessage(error, t.errors);
  const isPassphraseError = !!error && PASSPHRASE_ERRORS.includes(error.code);
  const hasSource = source === 'file' ? !!path : !!pem.trim();
  const sourceError = isPassphraseError
    ? undefined
    : (text ?? (showErrors && !hasSource ? t.vault.required : undefined));
  const handlePick = async () => {
    const picked = await pickKeyFile();

    if (picked) {
      onDirty();
      setError(undefined);
      setPath(picked);
      setName((prev) => prev || (picked.split(/[\\/]/).pop() ?? ''));
    }
  };
  const handleSubmit = () => {
    setShowErrors(true);
    setError(undefined);

    if (!name.trim() || isBusy) {
      return;
    }

    if (mode.kind === 'generate') {
      generateKey(name);
    } else if (mode.kind === 'rename') {
      updateKey({ id: mode.key.id, basedOn: mode.key.updatedAt, name, privateKey: { action: 'keep' } });
    } else if (hasSource) {
      importKey({ name, passphrase: passphrase || undefined, ...(source === 'file' ? { path } : { pem }) });
    }
  };

  return (
    <EditorPanel
      title={{ import: t.vault.importKey, generate: t.vault.newKey, rename: t.vault.renameKey }[mode.kind]}
      onSubmit={handleSubmit}
      onClose={onClose}
      footer={
        <>
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={isBusy}>
            {{ import: t.vault.importAction, generate: t.vault.generate, rename: t.common.save }[mode.kind]}
          </Button>
        </>
      }
    >
      <TextField
        label={t.vault.name}
        value={name}
        autoFocus
        error={showErrors && !name.trim() ? t.vault.required : mode.kind === 'rename' ? text : undefined}
        onChange={(value) => {
          onDirty();
          setName(value);
        }}
      />
      {mode.kind === 'generate' && <p className="text-muted text-xs">{t.vault.generateHint}</p>}
      {mode.kind === 'import' && (
        <>
          <Segmented
            ariaLabel={t.vault.importKey}
            value={source}
            options={[
              { value: 'file', label: t.vault.fromFile },
              { value: 'paste', label: t.vault.paste },
            ]}
            onChange={(value) => {
              setSource(value);
              setError(undefined);
            }}
          />
          {source === 'file' ? (
            <div>
              <Button icon="file" onClick={handlePick}>
                {t.vault.chooseFile}
              </Button>
              {path && <p className="text-muted mt-1.5 font-mono text-xs break-all">{path}</p>}
              {sourceError && (
                <p role="alert" className="text-error mt-1.5 text-xs">
                  {sourceError}
                </p>
              )}
            </div>
          ) : (
            <TextArea
              secret
              label={t.vault.privateKey}
              value={pem}
              placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
              error={sourceError}
              onChange={(value) => {
                onDirty();
                setPem(value);
              }}
            />
          )}
          <TextField
            ref={passphraseInput}
            secret
            label={t.vault.passphrase}
            hint={t.vault.passphraseHint}
            value={passphrase}
            error={isPassphraseError ? text : undefined}
            onChange={setPassphrase}
          />
        </>
      )}
    </EditorPanel>
  );
}
