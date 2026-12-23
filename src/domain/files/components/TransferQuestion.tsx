import { useState } from 'react';

import type { Choice, TransferQuestion as Question, Transfer } from '@/domain/files/apis/transfers.dto';
import Modal from '@/shared/components/Modal';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { formatModified, formatSize } from '@/utils/fileList';

interface TransferQuestionProps {
  transfer: Transfer;
  question: Question;
  /** More files may ask the same. */
  hasMore: boolean;
  onAnswer: (choice: Choice, forAll: boolean) => void;
  /** Without an answer: the transfer keeps waiting. */
  onClose: () => void;
}

/** Mount it with a `key` per question. */
export default function TransferQuestion({ transfer, question, hasMore, onAnswer, onClose }: TransferQuestionProps) {
  // state
  const [forAll, setForAll] = useState(false);

  // hooks
  const { t, locale } = useI18n();

  // handle
  const isUpload = transfer.direction === 'upload';
  const name = question.path.split(isUpload ? '/' : /[\\/]/).at(-1) || question.path;
  const file = (size: number, modified?: number) =>
    [formatSize(size, locale), formatModified(modified, locale)].filter(Boolean).join(' · ');
  const button = (choice: Choice, label: string, variant?: 'ghost' | 'danger' | 'primary') => (
    <Button variant={variant} data-autofocus={choice === 'skip' || undefined} onClick={() => onAnswer(choice, forAll)}>
      {label}
    </Button>
  );

  return (
    <Modal
      title={question.kind === 'exists' ? t.files.existsTitle(name) : t.files.unsafeTitle(name)}
      actions={
        question.kind === 'exists' ? (
          <>
            {button('skip', t.files.skip, 'ghost')}
            {button('rename', t.files.keepBoth)}
            {question.canReplace && button('replace', t.files.replace, 'primary')}
          </>
        ) : (
          <>
            {button('skip', t.files.skip, 'ghost')}
            {button('direct', t.files.overwriteDirectly, 'danger')}
          </>
        )
      }
      onClose={onClose}
    >
      <p className="font-mono text-xs break-all select-text">
        {isUpload ? `${transfer.hostName}: ` : ''}
        {question.path}
      </p>
      {question.kind === 'unsafe' && <p className="text-base-content mt-3">{t.files.unsafeBody}</p>}
      {question.kind === 'exists' && !question.canReplace && (
        <p className="text-base-content mt-3">{t.files.otherKind}</p>
      )}
      {question.kind === 'exists' && question.canReplace && (
        <dl className="bg-subtle text-base-content mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl p-3 text-xs">
          <dt>{t.files.incoming}</dt>
          <dd>{file(question.sourceSize, question.sourceModified)}</dd>
          <dt>{t.files.existing}</dt>
          <dd>{file(question.targetSize, question.targetModified)}</dd>
        </dl>
      )}
      {hasMore && (
        <label className="text-base-content mt-3 flex w-fit cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={forAll}
            className="accent-primary size-4"
            onChange={(e) => setForAll(e.target.checked)}
          />
          {t.files.applyToRest}
        </label>
      )}
    </Modal>
  );
}
