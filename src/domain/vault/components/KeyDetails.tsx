import { useEffect, useRef, useState } from 'react';

import { copyText, revealKeySecret } from '@/domain/vault/apis/keys';
import type { Key, KeySecret } from '@/domain/vault/apis/keys.dto';
import { useHosts } from '@/domain/vault/queries/hosts';
import { useKeyExport, useKeys } from '@/domain/vault/queries/keys';
import type { AppError } from '@/shared/api/common.dto';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';

/** A fixed count, so the dots don't tell the length. */
const DOTS = '••••••••';

type Copied = 'publicKey' | KeySecret;

interface ValueProps {
  label: string;
  /** Empty while hidden. */
  text?: string;
  isCopied: boolean;
  /** Only for a secret: shows or hides it. */
  onToggle?: () => void;
  onCopy: () => void;
}

function Value({ label, text, isCopied, onToggle, onCopy }: ValueProps) {
  // hooks
  const { t } = useI18n();

  return (
    <section aria-label={label}>
      <div className="mb-1 flex items-center gap-1">
        <h3 className="flex-1 text-xs font-medium">{label}</h3>
        <span aria-live="polite" className="text-muted text-xs">
          {isCopied && t.vault.copied}
        </span>
        {onToggle && (
          <IconButton
            icon={text === undefined ? 'eye' : 'eyeOff'}
            label={text === undefined ? t.common.show(label) : t.common.hide(label)}
            onClick={onToggle}
          />
        )}
        <IconButton icon="copy" label={t.vault.copyItem(label)} onClick={onCopy} />
      </div>
      {/* Focusable, so a keyboard can scroll a long key. */}
      <pre
        tabIndex={text === undefined ? undefined : 0}
        className="border-divider bg-base-200 max-h-40 overflow-y-auto rounded-xl border px-3 py-2 font-mono text-xs break-all whitespace-pre-wrap select-text"
      >
        {text ?? DOTS}
      </pre>
    </section>
  );
}

interface KeyDetailsProps {
  /** The key as it was opened. The panel follows its newest version. */
  value: Key;
  onEdit: (key: Key) => void;
  onDelete: (key: Key) => void;
  onClose: () => void;
}

/**
 * Right-side panel of a key. Mount it with a `key` per key and per hiding of the section:
 * loaded secrets live only here.
 */
export default function KeyDetails({ value, onEdit, onDelete, onClose }: KeyDetailsProps) {
  // ref
  const isMounted = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);

  // state
  const [shown, setShown] = useState<Partial<Record<KeySecret, string>>>({});
  const [copied, setCopied] = useState<Copied>();
  const [exported, setExported] = useState(false);

  // store
  const showError = useStore((s) => s.showError);

  // hooks
  const { t } = useI18n();

  // queries
  const { keys, isFetching } = useKeys();
  const { hosts } = useHosts();
  const { exportKey } = useKeyExport({
    onSuccess: (saved) => {
      if (saved) {
        setExported(true);
        setTimeout(() => setExported(false), 2_000);
      }
    },
  });

  // useEffect
  useEffect(() => {
    isMounted.current = true;

    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    const focused = document.activeElement;

    // Opened from the list, or after the form it replaces: not when the keys come back into view.
    if (!focused || focused === document.body || focused.closest('[data-key-list]')) {
      heading.current?.focus();
    }
  }, []);

  useEffect(() => {
    // Deleted here or by sync. While the list reloads, a new key may not be in it yet.
    if (!isFetching && !keys.some((k) => k.id === value.id)) {
      onClose();
    }
  }, [keys, isFetching, value.id, onClose]);

  // handle
  const key = keys.find((k) => k.id === value.id) ?? value;
  const users = hosts.filter((h) => h.authKind === 'key' && h.keyId === key.id);
  const secrets: { secret: KeySecret; label: string }[] = [
    { secret: 'privateKey', label: t.vault.privateKey },
    ...(key.hasPassphrase ? [{ secret: 'passphrase' as const, label: t.vault.passphrase }] : []),
  ];
  const handleCopy = (which: Copied, text: string) =>
    copyText(text).then(() => {
      if (isMounted.current) {
        setCopied(which);
        setTimeout(() => setCopied(undefined), 2_000);
      }
    });
  /** Loads one secret. Nothing when the component is gone: the answer may be for another key. */
  const handleLoad = (which: KeySecret) =>
    revealKeySecret(key.id, which).then((text) => (isMounted.current ? (text ?? '') : undefined));
  const handleToggle = (which: KeySecret) => {
    if (shown[which] !== undefined) {
      setShown((prev) => ({ ...prev, [which]: undefined }));
      return;
    }

    void handleLoad(which).then(
      (text) => text !== undefined && setShown((prev) => ({ ...prev, [which]: text })),
      showError,
    );
  };
  const handleCopySecret = (which: KeySecret) => {
    const loaded = shown[which];

    void (loaded === undefined ? handleLoad(which) : Promise.resolve(loaded))
      .then((text) => (text === undefined ? undefined : handleCopy(which, text)))
      .catch((err: AppError) => isMounted.current && showError(err));
  };

  return (
    <section
      aria-label={key.name}
      className="enter-right bg-card flex w-85 flex-none flex-col overflow-hidden rounded-xl"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          onClose();
        }
      }}
    >
      <div className="border-divider flex h-11 flex-none items-center gap-1 border-b pr-2 pl-4">
        <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 truncate font-semibold" title={key.name}>
          {key.name}
        </h2>
        <IconButton icon="edit" label={t.vault.editKey} onClick={() => onEdit(key)} />
        <IconButton icon="close" label={t.common.close} onClick={onClose} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">
        <section aria-label={t.vault.keyServers}>
          <h3 className="mb-1 flex items-center gap-1.5 text-xs font-medium">
            {t.vault.keyServers}
            <span className="bg-subtle rounded-md px-1.5">{users.length}</span>
          </h3>
          {users.length > 0 ? (
            <ul className="border-divider max-h-40 overflow-y-auto rounded-xl border">
              {users.map((host) => (
                <li key={host.id} className="border-divider border-b px-3 py-1.5 last:border-b-0">
                  <b className="block truncate font-semibold" title={host.name}>
                    {host.name}
                  </b>
                  <span className="text-muted block truncate font-mono text-xs" title={host.address}>
                    {host.address}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted text-xs">{t.vault.noKeyServers}</p>
          )}
        </section>
        <section aria-label={t.terminal.fingerprint}>
          <h3 className="mb-1 text-xs font-medium">{t.terminal.fingerprint}</h3>
          <p className="font-mono text-xs break-all select-text">{key.fingerprint}</p>
        </section>
        <Value
          label={t.vault.publicKey}
          text={key.publicKey}
          isCopied={copied === 'publicKey'}
          onCopy={() => {
            handleCopy('publicKey', key.publicKey).catch(showError);
          }}
        />
        {key.hasPrivateKey ? (
          secrets.map(({ secret, label }) => (
            <Value
              key={secret}
              label={label}
              text={shown[secret]}
              isCopied={copied === secret}
              onToggle={() => handleToggle(secret)}
              onCopy={() => handleCopySecret(secret)}
            />
          ))
        ) : (
          <p role="note" className="text-error text-xs">
            {t.vault.keyNeedsImport}
          </p>
        )}
      </div>
      <div className="border-divider flex flex-none items-center gap-1 border-t p-3">
        <IconButton icon="trash" label={t.common.delete} className="text-error" onClick={() => onDelete(key)} />
        <span className="flex-1" />
        {key.hasPrivateKey && (
          <Button icon="upload" onClick={() => exportKey(key.id)}>
            <span aria-live="polite">{exported ? t.vault.exported : t.vault.exportKey}</span>
          </Button>
        )}
      </div>
    </section>
  );
}
