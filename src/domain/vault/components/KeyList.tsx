import { useState } from 'react';

import type { Key } from '@/domain/vault/apis/keys.dto';
import KeyDetails from '@/domain/vault/components/KeyDetails';
import KeyEdit from '@/domain/vault/components/KeyEdit';
import KeyEditor from '@/domain/vault/components/KeyEditor';
import ListHeader from '@/domain/vault/components/ListHeader';
import useEditor from '@/domain/vault/components/useEditor';
import { useHosts } from '@/domain/vault/queries/hosts';
import { useKeyDelete, useKeys } from '@/domain/vault/queries/keys';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import useStoredState from '@/shared/hooks/useStoredState';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';

import cx from 'classnames';

type KeyPanel = { kind: 'import' } | { kind: 'generate' } | { kind: 'details'; key: Key } | { kind: 'edit'; key: Key };

const CARDS = 'grid grid-cols-[repeat(auto-fill,minmax(min(250px,100%),1fr))] gap-3';

export default function KeyList() {
  // state
  const [deleting, setDeleting] = useState<Key>();
  const [view, setView] = useStoredState('keys.view', ['grid', 'list']);

  // store
  const isShown = useStore((s) => s.activeTab === 'vault' && s.vaultSection === 'keys');

  // hooks
  const { t } = useI18n();
  const { editing, form, open, leave, replace, close, dismiss, markDirty, discardDialog } = useEditor<KeyPanel>();

  // queries
  const { keys, isLoading } = useKeys();
  const { hosts } = useHosts();
  const { deleteKey } = useKeyDelete({ onSuccess: () => setDeleting(undefined) });

  // handle
  const panel = editing === 'new' ? undefined : editing;
  const chosen = panel && 'key' in panel ? panel.key.id : undefined;
  const usersOf = (key?: Key) => hosts.filter((h) => h.authKind === 'key' && h.keyId === key?.id);
  const users = usersOf(deleting);
  const showDetails = (key: Key) => replace({ kind: 'details', key });
  const handleDelete = () => {
    if (deleting) {
      if (chosen === deleting.id) {
        dismiss();
      }

      deleteKey(deleting.id);
    }
  };

  return (
    <>
      <div className="bg-card flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
        <ListHeader title={t.vault.keys} description={t.vault.keysDescription}>
          <div className="bg-subtle flex rounded-[10px] p-0.5">
            {(['grid', 'list'] as const).map((v) => (
              <IconButton
                key={v}
                icon={v === 'grid' ? 'grid' : 'rows'}
                label={v === 'grid' ? t.vault.gridView : t.vault.listView}
                aria-pressed={view === v}
                className={cx('h-7!', view === v && 'bg-card shadow-seg')}
                onClick={() => setView(v)}
              />
            ))}
          </div>
          <Button icon="import" onClick={() => open({ kind: 'import' })}>
            {t.vault.importKey}
          </Button>
          <Button variant="primary" icon="plus" onClick={() => open({ kind: 'generate' })}>
            {t.vault.newKey}
          </Button>
        </ListHeader>
        <div data-key-list className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-3">
          {!isLoading && keys.length === 0 && <p className="text-muted py-8 text-center">{t.vault.keysEmpty}</p>}
          <ul className={view === 'grid' ? CARDS : 'overflow-hidden rounded-xl'}>
            {keys.map((key) => (
              <li key={key.id} className={cx(view === 'list' && 'border-divider border-b last:border-b-0')}>
                <button
                  type="button"
                  aria-pressed={chosen === key.id}
                  className={cx(
                    'flex w-full cursor-pointer items-center text-left',
                    view === 'grid'
                      ? 'border-divider bg-base-200 hover:border-base-300 hover:shadow-lift gap-3.5 rounded-[14px] border p-3.5 hover:-translate-y-0.5'
                      : 'hover:bg-subtle gap-3 px-3 py-2 hover:[--vee-muted:var(--color-base-content)] focus-visible:-outline-offset-2',
                    chosen === key.id && 'outline-primary outline-2 -outline-offset-2',
                  )}
                  onClick={() => open({ kind: 'details', key })}
                >
                  <span
                    className={cx(
                      'text-muted flex-none',
                      view === 'grid' && 'bg-subtle grid size-10.5 place-items-center rounded-[10px]',
                    )}
                  >
                    <Icon name="key" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate font-semibold" title={key.name}>
                      {key.name}
                    </b>
                    <span className="text-muted block truncate text-xs">
                      {key.algorithm} · {t.vault.serverCount(usersOf(key).length)}
                    </span>
                    {!key.hasPrivateKey && <span className="text-error block text-xs">{t.vault.keyNeedsImport}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {(panel?.kind === 'import' || panel?.kind === 'generate') && (
        <KeyEditor key={form} mode={panel} onDirty={markDirty} onSaved={showDetails} onClose={close} />
      )}
      {panel?.kind === 'details' && (
        // The key also forgets loaded secrets when the keys are hidden.
        <KeyDetails
          key={`${form}-${isShown}`}
          value={panel.key}
          onEdit={(key) => replace({ kind: 'edit', key })}
          onDelete={setDeleting}
          onClose={close}
        />
      )}
      {panel?.kind === 'edit' && (
        <KeyEdit
          key={form}
          value={panel.key}
          onDirty={markDirty}
          onSaved={showDetails}
          onCancel={() => leave(() => showDetails(panel.key))}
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
