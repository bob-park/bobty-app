import { useEffect } from 'react';

import ConnectSteps from '@/domain/ssh/components/ConnectSteps';
import PaneClosed from '@/domain/ssh/components/PaneClosed';
import PromptDialog from '@/domain/ssh/components/PromptDialog';
import StatusDot from '@/domain/ssh/components/StatusDot';
import { terminals } from '@/domain/ssh/hooks/terminals';
import usePaneDrag from '@/domain/ssh/hooks/usePaneDrag';
import useTerminal from '@/domain/ssh/hooks/useTerminal';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { showsSteps } from '@/utils/connectSteps';
import type { Edge, Rect } from '@/utils/splitTree';

import cx from 'classnames';

interface TerminalPaneProps {
  paneId: string;
  name: string;
  rect: Rect;
  /** Its tab is shown. */
  isVisible: boolean;
  /** It has the keyboard within its tab. */
  isActive: boolean;
  /** The only pane of its tab. */
  isAlone: boolean;
}

const DROP_AREAS: Record<Edge, string> = {
  left: 'inset-y-0 left-0 w-1/2',
  right: 'inset-y-0 right-0 w-1/2',
  top: 'inset-x-0 top-0 h-1/2',
  bottom: 'inset-x-0 bottom-0 h-1/2',
};

const percent = (fraction: number) => `${fraction * 100}%`;

/** Never unmounts on a split, a move or a tab switch: that would end the session. */
export default function TerminalPane({ paneId, name, rect, isVisible, isActive, isAlone }: TerminalPaneProps) {
  // store
  const pane = useStore((s) => s.panes[paneId]);
  const focusPane = useStore((s) => s.focusPane);
  const closePane = useStore((s) => s.closePane);
  const drop = useStore((s) => (s.drag?.over?.paneId === paneId ? s.drag.over.edge : undefined));

  // hooks
  const { t } = useI18n();
  const { containerRef, prompt, step, wasConnected, clearPrompt, reconnect } = useTerminal(paneId, pane.hostId);
  const { handlePointerDown } = usePaneDrag({ kind: 'pane', id: paneId });

  // handle
  const hasSteps = showsSteps(pane.status, wasConnected);

  // useEffect
  useEffect(() => {
    // A prompt takes the focus itself.
    if (isVisible && isActive && !prompt) {
      terminals.get(paneId)?.focus();
    }
  }, [isVisible, isActive, prompt, paneId]);

  return (
    <div
      className={cx('absolute p-1', !isVisible && 'invisible')}
      style={{
        left: percent(rect.left),
        top: percent(rect.top),
        width: percent(rect.width),
        height: percent(rect.height),
      }}
    >
      <section
        data-pane-id={paneId}
        aria-label={name}
        className={cx(
          'relative flex h-full flex-col overflow-hidden rounded-xl border bg-(--term-background)',
          isActive && !isAlone ? 'border-primary' : 'border-transparent',
        )}
        onPointerDownCapture={() => focusPane(paneId)}
        onFocusCapture={() => focusPane(paneId)}
      >
        {!isAlone && (
          <header
            className="border-divider flex h-8.5 flex-none cursor-grab items-center gap-2 border-b pr-1 pl-3.5 text-xs"
            onPointerDown={handlePointerDown}
          >
            <StatusDot status={pane.status} />
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <IconButton
              data-no-drag
              icon="close"
              label={t.terminal.closePane(name)}
              onClick={() => closePane(paneId)}
            />
          </header>
        )}
        <div className="relative min-h-0 flex-1 py-2.5 pr-1 pl-3.5">
          <div ref={containerRef} className="h-full select-text" />
          {hasSteps && (
            <ConnectSteps
              hostId={pane.hostId}
              name={name}
              step={step}
              hasFailed={pane.status === 'closed'}
              code={pane.code}
              onClose={() => closePane(paneId)}
              onReconnect={reconnect}
            />
          )}
          {prompt && (
            <PromptDialog
              key={prompt.promptId}
              {...prompt}
              autoFocus={isVisible && isActive}
              onAnswered={clearPrompt}
            />
          )}
        </div>
        {pane.status === 'closed' && !hasSteps && (
          <PaneClosed code={pane.code} onReconnect={reconnect} onClose={() => closePane(paneId)} />
        )}
        {drop && (
          <div className={cx('bg-primary/20 border-primary pointer-events-none absolute border-2', DROP_AREAS[drop])} />
        )}
      </section>
    </div>
  );
}
