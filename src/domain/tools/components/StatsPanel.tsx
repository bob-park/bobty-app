import type { Stats } from '@/domain/tools/apis/stats.dto';
import Sparkline from '@/domain/tools/components/Sparkline';
import ToolPanel from '@/domain/tools/components/ToolPanel';
import type { ToolPanelProps } from '@/domain/tools/components/ToolSidebar';
import { useStats } from '@/domain/tools/queries/stats';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { formatSize } from '@/utils/fileList';
import type { Rates } from '@/utils/stats';
import { WINDOW_MS, rates } from '@/utils/stats';

/** So that an idle network doesn't look busy. */
const MIN_NET_SCALE = 10 * 1024;

export default function StatsPanel({ sessionId }: ToolPanelProps) {
  // hooks
  const { t, locale } = useI18n();

  // queries
  const { samples, error, refetch } = useStats(sessionId);

  // handle
  const now = samples?.at(-1);

  return (
    <ToolPanel title={t.tools.stats} isConnected={sessionId !== undefined} error={error} onRetry={refetch}>
      {samples && now && (
        // Nothing in it takes the focus, and without that the keyboard can't scroll it.
        <div tabIndex={0} role="group" aria-label={t.tools.stats} className="min-h-0 flex-1 overflow-y-auto rounded-xl">
          <Graphs samples={samples} now={now} />
          {now.disks.map(({ mount, used, total }) => (
            <div key={mount} className="border-divider border-b px-3.5 py-2.5">
              <Row
                label={
                  <>
                    {t.tools.disk}{' '}
                    <span className="font-mono text-xs" data-tip={mount}>
                      {mount}
                    </span>
                  </>
                }
                value={`${formatSize(used, locale)} / ${formatSize(total, locale)}`}
              />
              <div className="bg-subtle mt-2 h-1.25 overflow-hidden rounded-full">
                <div className="bg-primary h-full rounded-full" style={{ width: `${(used / total) * 100}%` }} />
              </div>
            </div>
          ))}
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 px-3.5 py-3">
            {[
              [t.tools.os, now.os],
              [t.tools.kernel, now.kernel],
              [t.tools.uptime, t.tools.duration(now.uptimeMs / 1000)],
            ].map(([name, value]) => (
              <div key={name} className="contents">
                <dt className="text-muted">{name}</dt>
                <dd className="text-right break-words select-text">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </ToolPanel>
  );
}

function Graphs({ samples, now }: { samples: Stats[]; now: Stats }) {
  // hooks
  const { t, locale } = useI18n();

  // handle
  const x = (s: Stats) => Math.max(0, 1 - (now.uptimeMs - s.uptimeMs) / WINDOW_MS);
  const steps = samples.slice(1).flatMap((s, i) => {
    const step = rates(samples[i], s);

    return step ? [{ x: x(s), ...step }] : [];
  });
  const last = steps.at(-1);
  const line = (key: keyof Rates, scale: number) => steps.map((s) => ({ x: s.x, y: s[key] / scale }));
  const netScale = Math.max(MIN_NET_SCALE, ...steps.map((s) => Math.max(s.netIn, s.netOut)));
  const speed = (bytes?: number) => (bytes === undefined ? '–' : `${formatSize(Math.round(bytes), locale)}/s`);

  return [
    {
      label: t.tools.cpu,
      value: last ? percent(last.cpu, locale) : '–',
      points: line('cpu', 1),
    },
    {
      label: t.tools.memory,
      value: `${formatSize(now.memUsed, locale)} / ${formatSize(now.memTotal, locale)}`,
      points: samples.map((s) => ({ x: x(s), y: s.memUsed / (s.memTotal || 1) })),
    },
    { label: t.tools.netIn, value: speed(last?.netIn), points: line('netIn', netScale) },
    { label: t.tools.netOut, value: speed(last?.netOut), points: line('netOut', netScale) },
  ].map(({ label, value, points }) => (
    <div key={label} className="border-divider border-b px-3.5 py-2.5">
      <Row label={label} value={value} />
      <Sparkline points={points} />
    </div>
  ));
}

const percent = (fraction: number, locale: string) =>
  fraction.toLocaleString(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });

function Row({ label, value }: { label: React.ReactNode; value: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="font-mono text-xs font-semibold tabular-nums">{value}</span>
    </div>
  );
}
