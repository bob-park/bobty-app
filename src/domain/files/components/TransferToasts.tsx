import { useEffect, useRef, useState } from 'react';

import TransferQuestion from '@/domain/files/components/TransferQuestion';
import TransferToast from '@/domain/files/components/TransferToast';
import { useTransferActions, useTransfers } from '@/domain/files/queries/transfers';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { badge, isBrief, isOver, nextQuestion, shownTransfers } from '@/utils/transfers';

import cx from 'classnames';

/** The rest is a number. A drop of many files makes as many transfers. */
const LIMIT = 3;
const STAY = 5_000;

/** Transfers as cards over every tab, and the question that waits, on the SFTP tab. */
export default function TransferToasts() {
  // ref
  const container = useRef<HTMLElement>(null);
  /** When each brief transfer was first seen over. */
  const endedAt = useRef(new Map<number, number>());

  // state
  /** Questions the user closed without an answer. */
  const [putOff, setPutOff] = useState<number[]>([]);
  /** The transfer whose "Answer" was pressed. */
  const [asked, setAsked] = useState<number>();
  const [isCollapsed, setIsCollapsed] = useState(false);

  // store
  const isSftp = useStore((s) => s.activeTab === 'sftp');
  const isHistoryOpen = useStore((s) => s.isHistoryOpen);
  const isDragging = useStore((s) => !!s.fileDrag);
  const showTab = useStore((s) => s.showTab);

  // hooks
  const { t } = useI18n();

  // queries
  const { transfers } = useTransfers();
  const { answer, cancel, retry, clear, reveal } = useTransferActions();

  // useEffect
  const hasBrief = transfers.some(isBrief);

  useEffect(() => {
    const now = Date.now();
    const brief = transfers.filter(isBrief).map(({ id }) => id);

    endedAt.current = new Map(brief.map((id) => [id, endedAt.current.get(id) ?? now]));
  }, [transfers]);

  useEffect(() => {
    if (!hasBrief) {
      return;
    }

    const timer = setInterval(() => {
      // Not while someone is reading or about to press a button.
      if (container.current?.matches(':hover, :focus-within')) {
        return;
      }

      const old = [...endedAt.current].filter(([, at]) => Date.now() - at > STAY).map(([id]) => id);

      if (old.length > 0) {
        clear(old);
      }
    }, 500);

    return () => clearInterval(timer);
  }, [hasBrief, clear]);

  // handle
  const asking = nextQuestion(transfers, putOff, asked);
  const question = asking?.question;
  const { running } = badge(transfers);
  const over = transfers.filter(isOver);
  const handleAsk = (id: number) => {
    setAsked(id);
    showTab('sftp');
  };

  if (transfers.length === 0) {
    return null;
  }

  return (
    <>
      <section
        ref={container}
        aria-label={t.files.transfers}
        // Above the buttons at the bottom of a pane and the status bar of a terminal.
        className={cx(
          'screen-fade pointer-events-none absolute bottom-14 z-10 flex max-h-[calc(100%-4.5rem)] w-80 flex-col gap-2',
          // Beside the history, which is 320 px wide.
          isSftp && isHistoryOpen ? 'right-84' : 'right-4',
          // Not over the pane that takes the files.
          isDragging && 'invisible opacity-0',
        )}
      >
        {!isCollapsed && (
          <ul className="-m-4 flex min-h-0 flex-col gap-2 overflow-y-auto p-4">
            {shownTransfers(transfers, LIMIT).map((transfer) => (
              <TransferToast
                key={transfer.id}
                transfer={transfer}
                onCancel={() => cancel(transfer.id)}
                onRetry={() => retry(transfer.id)}
                onReveal={() => reveal(transfer.id)}
                onAsk={() => handleAsk(transfer.id)}
                onDismiss={() => clear([transfer.id])}
              />
            ))}
          </ul>
        )}
        <div
          className={cx(
            'border-base-300 bg-card pointer-events-auto flex h-9 flex-none items-center gap-0.5 self-end rounded-xl border pr-1 pl-3.5 text-xs shadow-xl',
            !isCollapsed && 'w-full',
          )}
        >
          <span className="mr-auto truncate pr-2">
            {running > 0 ? t.files.runningTransfers(running) : t.files.transfers}
            {!isCollapsed && transfers.length > LIMIT && (
              <span className="text-muted"> · {t.files.more(transfers.length - LIMIT)}</span>
            )}
          </span>
          {over.length > 0 && (
            <IconButton
              icon="trash"
              label={t.files.clearFinished}
              className="size-7!"
              onClick={() => clear(over.map(({ id }) => id))}
            />
          )}
          <IconButton
            icon={isCollapsed ? 'expand' : 'down'}
            label={isCollapsed ? t.files.expand : t.files.collapse}
            aria-expanded={!isCollapsed}
            className="size-7!"
            onClick={() => setIsCollapsed(!isCollapsed)}
          />
        </div>
      </section>
      {/* Outside the section: a modal inherits `pointer-events` from it. */}
      {isSftp && asking && question && (
        <TransferQuestion
          key={question.id}
          transfer={asking}
          question={question}
          hasMore={asking.isFolder || running > 1}
          onAnswer={(choice, forAll) => answer({ id: asking.id, questionId: question.id, choice, forAll })}
          onClose={() => {
            setPutOff([...putOff, question.id]);
            setAsked(undefined);
          }}
        />
      )}
    </>
  );
}
