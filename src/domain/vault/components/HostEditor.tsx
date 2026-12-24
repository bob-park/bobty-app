import { useState } from 'react';

import type { Group } from '@/domain/vault/apis/groups.dto';
import { revealPassword } from '@/domain/vault/apis/hosts';
import type { AuthKind, Host, SecretInput } from '@/domain/vault/apis/hosts.dto';
import { copyText } from '@/domain/vault/apis/keys';
import EditorPanel from '@/domain/vault/components/EditorPanel';
import TagInput from '@/domain/vault/components/TagInput';
import { useHostDuplicate, useHostSave } from '@/domain/vault/queries/hosts';
import { useKeys } from '@/domain/vault/queries/keys';
import type { AppError } from '@/shared/api/common.dto';
import Select from '@/shared/components/form/Select';
import TextField from '@/shared/components/form/TextField';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import Segmented from '@/shared/components/settings/Segmented';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { passwordToSave } from '@/utils/passwordInput';

interface HostEditorProps {
  /** Empty adds a server. */
  host?: Host;
  groups: Group[];
  /** The folder a new server starts in. */
  folderId?: string;
  tags: string[];
  onDirty: () => void;
  /** Asks before losing unsaved edits. */
  onLeave: (go: () => void) => void;
  onDelete: () => void;
  onSaved: (host: Host) => void;
  onClose: () => void;
}

/** Mount it with a `key` per host: the form starts from the props once. */
export default function HostEditor({
  host,
  groups,
  folderId,
  tags,
  onDirty,
  onLeave,
  onDelete,
  onSaved,
  onClose,
}: HostEditorProps) {
  // state
  const [form, setForm] = useState({
    name: host?.name ?? '',
    address: host?.address ?? '',
    port: String(host?.port ?? 22),
    username: host?.username ?? '',
    authKind: host?.authKind ?? ('password' as AuthKind),
    keyId: host?.keyId ?? '',
    groupId: (host ? host.groupId : folderId) ?? '',
    tags: host?.tags ?? [],
  });
  const [password, setPassword] = useState<SecretInput>(
    host?.hasPassword ? { action: 'keep' } : { action: 'set', value: '' },
  );
  const [showErrors, setShowErrors] = useState(false);

  // store
  const isShown = useStore((s) => s.activeTab === 'vault');

  // hooks
  const { t } = useI18n();

  // queries
  const { keys } = useKeys();
  const { saveHost, isLoading } = useHostSave({ onSuccess: onSaved });
  const { duplicateHost } = useHostDuplicate({ onSuccess: onSaved });

  // handle
  const change = (update: Partial<typeof form>) => {
    onDirty();
    setForm((prev) => ({ ...prev, ...update }));
  };
  const changePassword = (update: SecretInput) => {
    onDirty();
    setPassword(update);
  };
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
      password: passwordToSave(!!host?.hasPassword, password),
      keyId: form.keyId || undefined,
      groupId: form.groupId || undefined,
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
              <IconButton
                icon="copy"
                label={t.vault.duplicate}
                onClick={() => onLeave(() => duplicateHost({ id: host.id, name: t.vault.copyName(host.name) }))}
              />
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
        autoFocus
        onChange={(name) => change({ name })}
      />
      <div className="grid grid-cols-[1fr_84px] gap-3">
        <TextField
          label={t.vault.address}
          value={form.address}
          error={shown.address}
          onChange={(address) => change({ address })}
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
      {form.authKind === 'password' &&
        (password.action === 'keep' && host ? (
          <div>
            <span className="mb-1.5 block text-xs font-medium">{t.vault.password}</span>
            <div className="flex items-center gap-1">
              {/* The key: another tab hides the Vault without unmounting it. */}
              <SavedPassword key={String(isShown)} hostId={host.id} />
              <Button variant="ghost" onClick={() => changePassword({ action: 'set', value: '' })}>
                {t.vault.replace}
              </Button>
              <Button variant="ghost" onClick={() => changePassword({ action: 'clear' })}>
                {t.vault.remove}
              </Button>
            </div>
          </div>
        ) : (
          <TextField
            secret
            label={t.vault.password}
            hint={t.vault.passwordHint}
            value={password.action === 'set' ? password.value : ''}
            onChange={(value) => changePassword({ action: 'set', value })}
          />
        ))}
      {form.authKind === 'key' && (
        <Select
          label={t.vault.key}
          value={form.keyId}
          error={shown.keyId}
          hint={keys.length === 0 ? t.vault.noKeysHint : undefined}
          options={[
            { value: '', label: t.vault.chooseKey },
            ...keys.map((k) => ({ value: k.id, label: k.hasPrivateKey ? k.name : t.vault.keyLost(k.name) })),
          ]}
          onChange={(keyId) => change({ keyId })}
        />
      )}
      <Select
        label={t.vault.folder}
        value={form.groupId}
        options={[{ value: '', label: t.vault.noFolder }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
        onChange={(groupId) => change({ groupId })}
      />
      <TagInput value={form.tags} suggestions={tags} onChange={(value) => change({ tags: value })} />
    </EditorPanel>
  );
}

/** Holds the saved password only while it is on screen. */
function SavedPassword({ hostId }: { hostId: string }) {
  // state
  const [revealed, setRevealed] = useState<string>();

  // store
  const showError = useStore((s) => s.showError);

  // hooks
  const { t } = useI18n();

  // handle
  const handleReveal = () => {
    if (revealed !== undefined) {
      setRevealed(undefined);
    } else {
      revealPassword(hostId).then(
        (saved) => setRevealed(saved ?? ''),
        (error: AppError) => showError(error),
      );
    }
  };

  return (
    <>
      {revealed === undefined ? (
        <span className="text-muted flex-1">{t.vault.saved}</span>
      ) : (
        <>
          <span className="min-w-0 flex-1 font-mono text-xs break-all select-text">{revealed}</span>
          <IconButton icon="copy" label={t.vault.copyPassword} onClick={() => copyText(revealed)} />
        </>
      )}
      <IconButton
        icon={revealed === undefined ? 'eye' : 'eyeOff'}
        label={(revealed === undefined ? t.common.show : t.common.hide)(t.vault.password)}
        onClick={handleReveal}
      />
    </>
  );
}
