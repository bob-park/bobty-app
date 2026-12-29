import { useEffect, useRef, useState } from 'react';

import type { Group } from '@/domain/vault/apis/groups.dto';
import { revealPassword } from '@/domain/vault/apis/hosts';
import type { AuthKind, Host, SecretInput } from '@/domain/vault/apis/hosts.dto';
import EditorPanel from '@/domain/vault/components/EditorPanel';
import KeySelect from '@/domain/vault/components/KeySelect';
import SavedSecretField from '@/domain/vault/components/SavedSecretField';
import TagInput from '@/domain/vault/components/TagInput';
import { useHostSave } from '@/domain/vault/queries/hosts';
import { useKeys } from '@/domain/vault/queries/keys';
import TextField from '@/shared/components/form/TextField';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import Segmented from '@/shared/components/settings/Segmented';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { folderPath, folderPathName, lastingFolder } from '@/utils/folderTree';
import { lastOctet } from '@/utils/hostCopy';
import { passwordToSave } from '@/utils/passwordInput';

interface HostEditorProps {
  /** Empty adds a server. */
  host?: Host;
  /** Adds a server that starts with these values and the saved password of this id. */
  copyOf?: Host;
  groups: Group[];
  /** Where a new server goes. */
  folderId?: string;
  tags: string[];
  onDirty: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onSaved: (host: Host) => void;
  onClose: () => void;
}

/** Mount it with a `key` per host: the form starts from the props once. */
export default function HostEditor({
  host,
  copyOf,
  groups,
  folderId,
  tags,
  onDirty,
  onDuplicate,
  onDelete,
  onSaved,
  onClose,
}: HostEditorProps) {
  /** Where the form starts, and whose saved password it shows. */
  const source = host ?? copyOf;

  // ref
  const address = useRef<HTMLInputElement>(null);

  // state
  const [form, setForm] = useState({
    name: source?.name ?? '',
    address: source?.address ?? '',
    port: String(source?.port ?? 22),
    username: source?.username ?? '',
    authKind: source?.authKind ?? ('password' as AuthKind),
    keyId: source?.keyId ?? '',
    tags: source?.tags ?? [],
  });
  const [password, setPassword] = useState<SecretInput>(
    source?.hasPassword ? { action: 'keep' } : { action: 'set', value: '' },
  );
  const [showErrors, setShowErrors] = useState(false);
  /** The folder it starts in and those above: one may be deleted before saving. */
  const [startPath] = useState(() => folderPath(groups, source ? source.groupId : folderId));

  // store
  const isShown = useStore((s) => s.activeTab === 'vault' && s.vaultSection === 'servers');

  // hooks
  const { t } = useI18n();

  // queries
  const { keys } = useKeys();
  const { saveHost, isLoading } = useHostSave({ onSuccess: onSaved });

  // useEffect
  useEffect(() => {
    const input = address.current;

    // Of a copy, usually only the address changes.
    if (copyOf && input) {
      input.focus();
      input.setSelectionRange(...(lastOctet(input.value) ?? [input.value.length, input.value.length]));
    }
    // Once, like the form.
  }, []);

  // handle
  const change = (update: Partial<typeof form>) => {
    onDirty();
    setForm((prev) => ({ ...prev, ...update }));
  };
  const changePassword = (update: SecretInput) => {
    onDirty();
    setPassword(update);
  };
  const groupId = lastingFolder(groups, startPath, source ? source.groupId : folderId);
  const folder = folderPathName(groups, groupId);
  const port = /^\d+$/.test(form.port.trim()) ? Number(form.port) : 0;
  const addressError = !form.address.trim()
    ? t.vault.required
    : /\s/.test(form.address.trim())
      ? t.vault.noSpaces
      : undefined;
  const errors = {
    address: addressError,
    port: port < 1 || port > 65535 ? t.vault.portRange : undefined,
    username: form.username.trim() ? undefined : t.vault.required,
    keyId: form.authKind === 'key' && !keys.some((k) => k.id === form.keyId) ? t.vault.chooseKey : undefined,
  };
  const shown = showErrors ? errors : ({} as Partial<typeof errors>);
  const handleSubmit = () => {
    setShowErrors(true);

    if (Object.values(errors).some(Boolean) || isLoading) {
      return;
    }

    saveHost({
      ...form,
      id: host?.id,
      basedOn: host?.updatedAt,
      port,
      password: passwordToSave(!!source?.hasPassword, password, copyOf?.id),
      keyId: form.keyId || undefined,
      groupId,
    });
  };

  return (
    <EditorPanel
      title={host ? t.vault.editServer : t.vault.addServer}
      onSubmit={handleSubmit}
      onClose={onClose}
      footer={
        <>
          {host && (
            <>
              <IconButton icon="trash" label={t.common.delete} className="text-error" onClick={onDelete} />
              <IconButton icon="copy" label={t.vault.duplicate} onClick={onDuplicate} />
            </>
          )}
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={isLoading}>
            {t.common.save}
          </Button>
        </>
      }
    >
      <TextField
        label={t.vault.name}
        value={form.name}
        placeholder={form.address}
        autoFocus={!copyOf}
        onChange={(name) => change({ name })}
      />
      <div className="grid grid-cols-[1fr_84px] gap-3">
        <TextField
          ref={address}
          label={t.vault.address}
          value={form.address}
          error={shown.address}
          onChange={(value) => change({ address: value })}
        />
        <TextField
          label={t.vault.port}
          value={form.port}
          inputMode="numeric"
          error={shown.port}
          onChange={(value) => change({ port: value })}
        />
      </div>
      <TextField
        label={t.vault.username}
        value={form.username}
        error={shown.username}
        onChange={(username) => change({ username })}
      />
      <div>
        <span className="mb-1.5 block text-xs font-medium">{t.vault.auth}</span>
        <Segmented
          ariaLabel={t.vault.auth}
          value={form.authKind}
          options={[
            { value: 'password', label: t.vault.password },
            { value: 'key', label: t.vault.sshKey },
          ]}
          onChange={(authKind) => change({ authKind })}
        />
      </div>
      {form.authKind === 'password' && (
        <SavedSecretField
          // The key forgets a loaded password when the servers are hidden without unmounting this.
          key={String(isShown)}
          label={t.vault.password}
          hint={copyOf?.passwordLost ? t.vault.passwordNotCopied : t.vault.passwordHint}
          hasSaved={!!source?.hasPassword}
          load={() => revealPassword(source!.id)}
          value={password}
          onChange={changePassword}
        />
      )}
      {form.authKind === 'key' && (
        <KeySelect keys={keys} value={form.keyId} error={shown.keyId} onChange={(keyId) => change({ keyId })} />
      )}
      {folder && (
        <div>
          <span className="mb-1.5 block text-xs font-medium">{t.vault.folder}</span>
          <p className="break-words">{folder}</p>
        </div>
      )}
      <TagInput value={form.tags} suggestions={tags} onChange={(value) => change({ tags: value })} />
    </EditorPanel>
  );
}
