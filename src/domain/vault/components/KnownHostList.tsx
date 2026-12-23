import { useState } from 'react';

import type { KnownHost } from '@/domain/vault/apis/knownHosts.dto';
import ListHeader from '@/domain/vault/components/ListHeader';
import { useKnownHostDelete, useKnownHosts } from '@/domain/vault/queries/knownHosts';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

export default function KnownHostList() {
  // state
  const [deleting, setDeleting] = useState<KnownHost>();

  // hooks
  const { t } = useI18n();

  // queries
  const { knownHosts, isLoading } = useKnownHosts();
  const { deleteKnownHost } = useKnownHostDelete({ onSuccess: () => setDeleting(undefined) });

  // handle
  const nameOf = (host: KnownHost) => `${host.address}:${host.port}`;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListHeader title={t.vault.knownHosts} description={t.vault.knownHostsDescription} />
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {!isLoading && knownHosts.length === 0 && <p className="text-muted py-8 text-center">{t.vault.noKnownHosts}</p>}
        <ul className="bg-card overflow-hidden rounded-xl">
          {knownHosts.map((host) => (
            <li key={host.id} className="border-divider flex items-center gap-3 border-b px-3 py-2 last:border-b-0">
              <span className="text-muted">
                <Icon name="shield" />
              </span>
              <div className="min-w-0 flex-1">
                <b className="block truncate font-semibold">{nameOf(host)}</b>
                <span className="text-muted block truncate font-mono text-xs select-text" title={host.fingerprint}>
                  {host.algorithm} · {host.fingerprint}
                </span>
              </div>
              <IconButton icon="trash" label={t.vault.deleteItem(nameOf(host))} onClick={() => setDeleting(host)} />
            </li>
          ))}
        </ul>
      </div>
      {deleting && (
        <ConfirmDialog
          title={t.vault.deleteTitle(nameOf(deleting))}
          confirmLabel={t.common.delete}
          icon="trash"
          danger
          onConfirm={() => deleteKnownHost(deleting.id)}
          onClose={() => setDeleting(undefined)}
        >
          {t.vault.deleteKnownHostBody}
        </ConfirmDialog>
      )}
    </div>
  );
}
