import { useState } from 'react';

import { copyText } from '@/domain/vault/apis/keys';
import type { Key } from '@/domain/vault/apis/keys.dto';
import KeyEditor, { type KeyEditorMode } from '@/domain/vault/components/KeyEditor';
import ListHeader from '@/domain/vault/components/ListHeader';
import useEditor from '@/domain/vault/components/useEditor';
import { useHosts } from '@/domain/vault/queries/hosts';
import { useKeyDelete, useKeys } from '@/domain/vault/queries/keys';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

export default function KeyList() {
  // state
  const [deleting, setDeleting] = useState<Key>();
  const [copied, setCopied] = useState<string>();

  // hooks
  const { t } = useI18n();
  const { editing, open, close, markDirty, discardDialog } = useEditor<KeyEditorMode>();

  // queries
  const { keys, isLoading } = useKeys();
  const { hosts } = useHosts();
  const { deleteKey } = useKeyDelete({ onSuccess: () => setDeleting(undefined) });

  // handle
  const mode = editing === 'new' ? undefined : editing;
  const users = hosts.filter((h) => h.authKind === 'key' && h.keyId === deleting?.id);
  const handleCopy = (key: Key) => {
    void copyText(key.publicKey).then(() => {
      setCopied(key.id);
      setTimeout(() => setCopied(undefined), 2_000);
    });
  };
  const handleDelete = () => {
    if (deleting) {
      close();
      deleteKey(deleting.id);
    }
  };

  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col">
        <ListHeader title={t.vault.keys} description={t.vault.keysDescription}>
          <Button icon="import" onClick={() => open({ kind: 'import' })}>
            {t.vault.importKey}
          </Button>
          <Button variant="primary" icon="plus" onClick={() => open({ kind: 'generate' })}>
            {t.vault.newKey}
          </Button>
        </ListHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {!isLoading && keys.length === 0 && <p className="text-muted py-8 text-center">{t.vault.noKeys}</p>}
          <ul className="bg-card overflow-hidden rounded-xl">
            {keys.map((key) => (
              <li key={key.id} className="border-divider flex items-center gap-3 border-b px-3 py-2 last:border-b-0">
                <span className="text-muted">
                  <Icon name="key" />
                </span>
                <div className="min-w-0 flex-1">
                  <b className="block truncate font-semibold">{key.name}</b>
                  <span className="text-muted block truncate font-mono text-xs select-text" title={key.fingerprint}>
                    {key.algorithm} · {key.fingerprint}
                  </span>
                  {!key.hasPrivateKey && <span className="text-error text-xs">{t.vault.keyNeedsImport}</span>}
                </div>
                <Button variant="ghost" icon="copy" onClick={() => handleCopy(key)}>
                  <span aria-live="polite">{copied === key.id ? t.vault.copied : t.vault.copyPublicKey}</span>
                </Button>
                <IconButton icon="trash" label={t.vault.deleteItem(key.name)} onClick={() => setDeleting(key)} />
                <IconButton
                  icon="edit"
                  label={t.vault.editItem(key.name)}
                  onClick={() => open({ kind: 'rename', key })}
                />
              </li>
            ))}
          </ul>
        </div>
      </div>
      {mode && (
        <KeyEditor
          key={mode.kind === 'rename' ? mode.key.id : mode.kind}
          mode={mode}
          onDirty={markDirty}
          onClose={close}
        />
      )}
      {discardDialog}
      {deleting && (
        <ConfirmDialog
          title={t.vault.deleteTitle(deleting.name)}
          confirmLabel={t.common.delete}
          icon="trash"
          danger
          onConfirm={handleDelete}
          onClose={() => setDeleting(undefined)}
        >
          {users.length > 0 ? (
            <>
              {t.vault.keyInUse}
              <ul className="text-base-content mt-2 max-h-40 list-disc overflow-y-auto pl-5">
                {users.map((host) => (
                  <li key={host.id}>{host.name}</li>
                ))}
              </ul>
            </>
          ) : (
            t.vault.deleteKeyBody
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
