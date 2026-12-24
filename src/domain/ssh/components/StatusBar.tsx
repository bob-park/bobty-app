import { useConnections } from '@/domain/ssh/queries/connections';
import { usePorts } from '@/domain/ssh/queries/ports';
import { useStats } from '@/domain/tools/queries/stats';
import { useHosts } from '@/domain/vault/queries/hosts';
import Icon from '@/shared/components/icons/Icon';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { formatSize } from '@/utils/fileList';
import { rates } from '@/utils/stats';

/** Follows the active pane. */
export default function StatusBar({ hostId, sessionId }: { hostId?: string; sessionId?: number }) {
  // hooks
  const { t, locale } = useI18n();

  // queries
  const { hosts } = useHosts();
  const { connections } = useConnections();
  const { samples } = useStats(sessionId);
  const { ports } = usePorts(hostId);

  // handle
  const host = hosts.find((h) => h.id === hostId);
  const connection = connections.find((c) => c.hostId === hostId);
  const [prev, now] = samples?.slice(-2) ?? [];
  const speed = now && rates(prev, now);
  const size = (bytes: number) => formatSize(Math.round(bytes), locale);

  return (
    <footer className="text-muted flex h-7 flex-none items-center gap-4 px-3.5 text-xs whitespace-nowrap tabular-nums">
      {connection?.latencyMs !== undefined && (
        <span className="flex items-center gap-2">
          <span className="bg-success size-1.75 rounded-full" />
          {t.vault.latency(connection.latencyMs)}
        </span>
      )}
      {host && (
        <span className="min-w-0 flex-1 truncate">
          {host.username}@{host.address}
        </span>
      )}
      {ports.length > 0 && (
        <span className="flex items-center gap-1 [&_svg]:size-3.5">
          <Icon name="ports" />
          {t.tools.portCount(ports.length)}
        </span>
      )}
      {now && (
        <>
          {speed && (
            <span>
              {t.tools.cpu} {speed.cpu.toLocaleString(locale, { style: 'percent' })}
            </span>
          )}
          <span aria-label={`${t.tools.memory} ${size(now.memUsed)} / ${size(now.memTotal)}`} role="img">
            {size(now.memUsed)} / {size(now.memTotal)}
          </span>
          {speed && (
            <>
              <span aria-label={`${t.tools.netIn} ${size(speed.netIn)}/s`} role="img">
                ↓ {size(speed.netIn)}/s
              </span>
              <span aria-label={`${t.tools.netOut} ${size(speed.netOut)}/s`} role="img">
                ↑ {size(speed.netOut)}/s
              </span>
            </>
          )}
        </>
      )}
    </footer>
  );
}
