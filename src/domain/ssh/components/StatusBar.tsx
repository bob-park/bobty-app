import { useConnections } from '@/domain/ssh/queries/connections';
import { useHosts } from '@/domain/vault/queries/hosts';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

/** Follows the active pane. */
export default function StatusBar({ hostId }: { hostId?: string }) {
  // hooks
  const { t } = useI18n();

  // queries
  const { hosts } = useHosts();
  const { connections } = useConnections();

  // handle
  const host = hosts.find((h) => h.id === hostId);
  const connection = connections.find((c) => c.hostId === hostId);

  return (
    <footer className="text-muted flex h-7 flex-none items-center gap-4 px-3.5 text-xs">
      {connection?.latencyMs !== undefined && (
        <span className="flex items-center gap-2">
          <span className="bg-success size-1.75 rounded-full" />
          {t.vault.latency(connection.latencyMs)}
        </span>
      )}
      {host && (
        <span className="truncate">
          {host.username}@{host.address}
        </span>
      )}
    </footer>
  );
}
