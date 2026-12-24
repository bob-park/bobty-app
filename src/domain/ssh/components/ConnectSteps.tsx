import type { ConnectStep } from '@/domain/ssh/apis/terminal.dto';
import HostIcon from '@/domain/vault/components/HostIcon';
import { useHosts } from '@/domain/vault/queries/hosts';
import Icon from '@/shared/components/icons/Icon';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import type { StepState } from '@/utils/connectSteps';
import { connectSteps } from '@/utils/connectSteps';
import { errorMessage } from '@/utils/errorMessage';
import { serverOf } from '@/utils/workspace';

import cx from 'classnames';

interface ConnectStepsProps {
  hostId: string;
  name: string;
  step: ConnectStep;
  hasFailed: boolean;
  /** Why it failed. Missing gets the generic text. */
  code?: string;
  onClose: () => void;
  onReconnect: () => void;
}

/** In a low pane only the steps and a failure's reason stay. */
const DETAIL = '[@container(height<352px)]:hidden';

const MARKS: Record<StepState, string> = {
  done: 'bg-success/12 text-success',
  active: 'text-base-content',
  failed: 'bg-error/12 text-error',
  waiting: '',
};

/** Covers the terminal of a pane until its first connection is up, or tells where it failed. */
export default function ConnectSteps({ hostId, name, step, hasFailed, code, onClose, onReconnect }: ConnectStepsProps) {
  // hooks
  const { t } = useI18n();

  // queries
  const { hosts } = useHosts();

  // handle
  const host = hosts.find((h) => h.id === hostId);
  const s = t.terminal.steps;
  const details: Record<ConnectStep, string | undefined> = {
    tcp: host && `${host.address}:${host.port}`,
    handshake: s.handshakeDetail,
    auth: host && s.authDetail(host.username),
    shell: s.shellDetail,
  };
  const reason = errorMessage({ code: code ?? 'UNKNOWN', message: '' }, t.errors);
  const hint = code === 'HOST_KEY_CHANGED' ? t.terminal.hostKeyChanged : undefined;

  return (
    <div className="[container-type:size] absolute inset-0 flex overflow-auto bg-(--term-background)">
      <div className="m-auto flex w-full max-w-80 flex-col items-center gap-5 p-4">
        <div
          className={cx(
            'bg-subtle flex size-16 flex-none items-center justify-center rounded-2xl [&_svg]:size-8',
            DETAIL,
          )}
        >
          <HostIcon os={host?.os} />
        </div>
        <div className="w-full min-w-0 text-center">
          <h2 className="truncate text-sm font-semibold">{name}</h2>
          {host && <p className="text-muted truncate font-mono text-xs">{serverOf(host)}</p>}
        </div>
        {/* Mounted for as long as the steps show, so each change of its text is announced. */}
        <p role="status" className="sr-only">
          {s[step]}, {t.terminal.stepStates[hasFailed ? 'failed' : 'active']}
          {hasFailed && ` ${reason}${hint ? ` ${hint}` : ''}`}
        </p>
        <ol className="flex w-full flex-col gap-3">
          {connectSteps(step, hasFailed).map(({ step: item, state }) => (
            <li key={item} className="flex gap-3">
              <span className={cx('flex size-6 flex-none items-center justify-center rounded-full', MARKS[state])}>
                {state === 'done' && <Icon name="check" />}
                {state === 'failed' && <Icon name="close" />}
                {state === 'active' && <Icon name="spinner" />}
                {state === 'waiting' && <span className="border-muted size-3.5 rounded-full border-[1.5px]" />}
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className={cx(state === 'waiting' && 'text-muted')}>
                  {s[item]}
                  <span className="sr-only">, {t.terminal.stepStates[state]}</span>
                </p>
                {state === 'failed' ? (
                  <p className="text-error">
                    {reason}
                    {hint && <span className="text-base-content block">{hint}</span>}
                  </p>
                ) : (
                  details[item] && <p className={cx('text-muted break-words', DETAIL)}>{details[item]}</p>
                )}
              </div>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap justify-center gap-2">
          {hasFailed ? (
            <>
              <Button variant="ghost" onClick={onClose}>
                {t.common.close}
              </Button>
              <Button icon="redo" onClick={onReconnect}>
                {t.terminal.reconnect}
              </Button>
            </>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              {t.common.cancel}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
