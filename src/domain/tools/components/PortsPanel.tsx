import { useId, useState } from 'react';

import { usePortAdd, usePortOpen, usePortRemove, usePorts } from '@/domain/ssh/queries/ports';
import ToolPanel from '@/domain/tools/components/ToolPanel';
import type { ToolPanelProps } from '@/domain/tools/components/ToolSidebar';
import { copyText } from '@/domain/vault/apis/keys';
import { FOCUS_RING } from '@/shared/components/form/Field';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { errorMessage } from '@/utils/errorMessage';
import { isWebPort, parsePort } from '@/utils/ports';

import cx from 'classnames';

export default function PortsPanel({ pane, sessionId }: ToolPanelProps) {
  // state
  const [text, setText] = useState('');
  const [isWrong, setIsWrong] = useState(false);

  // hooks
  const { t } = useI18n();
  const noteId = useId();

  // queries
  const { ports } = usePorts(pane.hostId);
  const { addPort, isLoading, error, reset } = usePortAdd({ onSuccess: () => setText('') });
  const { removePort } = usePortRemove();
  const { openPort } = usePortOpen();

  // handle
  const note = isWrong ? t.tools.portWrong : error && errorMessage(error, t.errors);
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const port = parsePort(text);

    setIsWrong(!port);

    if (port && sessionId !== undefined && !isLoading) {
      addPort({ sessionId, ...port });
    }
  };

  return (
    <ToolPanel
      isConnected={sessionId !== undefined}
      title={t.tools.ports}
      actions={
        <span className="text-muted pr-1.5 text-xs tabular-nums" role="status">
          {t.tools.portCount(ports.length)}
        </span>
      }
    >
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {ports.length === 0 && <li className="text-muted px-6 py-5 text-center">{t.tools.noPorts}</li>}
        {ports.map(({ id, local, remote, isAuto, error: code }) => (
          <li key={id} className="border-divider flex items-center gap-0.5 border-b py-2 pr-2 pl-3.5">
            <span className={cx('mr-2 size-1.75 flex-none rounded-full', code ? 'bg-error' : 'bg-success')} />
            <div className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <b className="font-semibold tabular-nums">{remote}</b>
                {isAuto && <span className="bg-subtle text-muted rounded-full px-2 text-[11px]">{t.tools.auto}</span>}
              </span>
              <span className="text-muted block truncate font-mono text-xs">
                localhost:{local} → {remote}
              </span>
              {code && (
                <span className="text-error block text-xs">{errorMessage({ code, message: '' }, t.errors)}</span>
              )}
            </div>
            {isWebPort(remote) && (
              <IconButton
                icon="globe"
                label={`${t.tools.openPort}: ${remote}`}
                tip={t.tools.openPort}
                onClick={() => openPort(id)}
              />
            )}
            <IconButton
              icon="copy"
              label={`${t.tools.copyPort}: ${remote}`}
              tip={t.tools.copyPort}
              onClick={() => copyText(`localhost:${local}`)}
            />
            <IconButton
              icon="close"
              label={`${t.tools.closePort}: ${remote}`}
              tip={t.tools.closePort}
              onClick={() => removePort(id)}
            />
          </li>
        ))}
      </ul>
      <form className="border-divider flex-none border-t p-2.5" onSubmit={handleSubmit}>
        <div
          className={cx(
            'text-muted flex h-9 items-center gap-1 rounded-xl border pr-1 pl-3',
            note ? 'border-error' : 'border-base-300',
            FOCUS_RING,
          )}
        >
          <input
            aria-label={t.tools.addPort}
            aria-invalid={!!note}
            aria-describedby={noteId}
            placeholder={t.tools.addPortExample}
            autoComplete="off"
            spellCheck={false}
            className="text-base-content placeholder:text-muted min-w-0 flex-1 bg-transparent outline-none"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setIsWrong(false);
              reset();
            }}
          />
          <IconButton type="submit" icon="plus" label={t.tools.addPort} disabled={!text.trim()} />
        </div>
        <p id={noteId} role="status" className="text-error text-xs not-empty:pt-1.5">
          {note}
        </p>
      </form>
    </ToolPanel>
  );
}
