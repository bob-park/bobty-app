import { useState } from 'react';

import ToolPanel from '@/domain/tools/components/ToolPanel';
import type { ToolPanelProps } from '@/domain/tools/components/ToolSidebar';
import { useProcesses } from '@/domain/tools/queries/processes';
import { FOCUS_RING } from '@/shared/components/form/Field';
import Icon from '@/shared/components/icons/Icon';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { formatSize } from '@/utils/fileList';
import type { ProcessSort } from '@/utils/processes';
import { visibleRows } from '@/utils/processes';

import cx from 'classnames';

const COLUMNS: { id: ProcessSort; className: string }[] = [
  { id: 'name', className: 'pl-3.5 text-left' },
  { id: 'user', className: 'w-20 text-left' },
  { id: 'cpu', className: 'w-15 text-right' },
  { id: 'memory', className: 'w-22 pr-3.5 text-right' },
];

export default function ProcessPanel({ sessionId }: ToolPanelProps) {
  // state
  const [query, setQuery] = useState('');
  const [{ sort, desc }, setSort] = useState<{ sort: ProcessSort; desc: boolean }>({ sort: 'cpu', desc: true });

  // hooks
  const { t, locale } = useI18n();

  // queries
  const { rows, error, refetch } = useProcesses(sessionId);

  // handle
  const shown = visibleRows(rows ?? [], { query, sort, desc });
  const handleSort = (id: ProcessSort) =>
    // Numbers are asked for the biggest first, names from A.
    setSort({ sort: id, desc: id === sort ? !desc : id === 'cpu' || id === 'memory' });

  return (
    <ToolPanel
      title={t.tools.processes}
      actions={
        rows && <span className="text-muted pr-1.5 text-xs tabular-nums">{t.tools.processCount(shown.length)}</span>
      }
      isConnected={sessionId !== undefined}
      error={error}
      onRetry={refetch}
    >
      {rows && (
        <>
          <label
            className={cx(
              'border-base-300 text-muted mx-3 my-2 flex h-8 flex-none items-center gap-2 rounded-xl border px-3',
              FOCUS_RING,
            )}
          >
            <Icon name="search" />
            <input
              aria-label={t.tools.searchProcesses}
              placeholder={t.tools.searchProcesses}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="text-base-content placeholder:text-muted min-w-0 flex-1 bg-transparent outline-none"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <table className="w-full table-fixed text-xs">
              <thead className="bg-card sticky top-0 z-1">
                <tr>
                  {COLUMNS.map(({ id, className }) => (
                    <th
                      key={id}
                      aria-sort={id === sort ? (desc ? 'descending' : 'ascending') : 'none'}
                      className={cx('text-muted py-1 pr-2 font-normal', className)}
                    >
                      <button
                        type="button"
                        className={cx(
                          'hover:text-base-content inline-flex cursor-pointer items-center gap-0.5 rounded-md py-1 [&_svg]:size-3',
                          id === sort && 'text-base-content font-semibold',
                        )}
                        onClick={() => handleSort(id)}
                      >
                        {t.tools[id]}
                        {id === sort && <Icon name={desc ? 'down' : 'expand'} />}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono">
                {shown.map(({ pid, name, user, cpu, memory }) => (
                  <tr key={pid} className="border-divider border-t">
                    <td className="truncate py-1.5 pr-2 pl-3.5" data-tip={`${name} · PID ${pid}`}>
                      {name}
                    </td>
                    <td className="text-muted truncate pr-2" data-tip={user}>
                      {user}
                    </td>
                    <td className="pr-2 text-right tabular-nums">
                      {cpu === undefined
                        ? '–'
                        : cpu.toLocaleString(locale, {
                            style: 'percent',
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          })}
                    </td>
                    <td className="pr-3.5 text-right tabular-nums">{formatSize(memory, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length === 0 && (
              <p role="status" className="text-muted px-4 py-5 text-center">
                {t.tools.noProcesses}
              </p>
            )}
          </div>
        </>
      )}
    </ToolPanel>
  );
}
