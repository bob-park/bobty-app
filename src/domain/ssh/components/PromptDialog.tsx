import { useEffect, useRef, useState } from 'react';

import { answerPrompt } from '@/domain/ssh/apis/terminal';
import type { Answer, Prompt } from '@/domain/ssh/apis/terminal.dto';
import TextField from '@/shared/components/form/TextField';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

interface PromptDialogProps {
  promptId: number;
  prompt: Prompt;
  /** Take the keyboard: this pane is the one in use. */
  autoFocus: boolean;
  onAnswered: () => void;
}

/** A question inside its pane, so other panes stay usable. Mount it with a `key` per prompt. */
export default function PromptDialog({ promptId, prompt, autoFocus, onAnswered }: PromptDialogProps) {
  // ref
  const form = useRef<HTMLFormElement>(null);

  // state
  const [texts, setTexts] = useState<string[]>([]);

  // hooks
  const { t } = useI18n();

  // useEffect
  useEffect(() => {
    // Also when a hidden tab is shown later. Trusting a key should be a choice, not a stray Enter,
    // so a host key prompt starts on its first button, Cancel.
    if (autoFocus) {
      form.current?.querySelector<HTMLElement>(prompt.kind === 'hostKey' ? 'button' : 'input')?.focus();
    }
  }, [autoFocus, prompt.kind]);

  // handle
  const questions =
    prompt.kind === 'questions'
      ? prompt.questions
      : prompt.kind === 'password'
        ? [{ text: t.vault.password, echo: false }]
        : [];
  const title = {
    hostKey: t.terminal.newHost,
    password: t.terminal.enterPassword,
    questions: (prompt.kind === 'questions' && prompt.name) || t.terminal.serverAsks,
  }[prompt.kind];
  const handleAnswer = (answer: Answer) => {
    onAnswered();
    void answerPrompt(promptId, answer);
  };
  const handleSubmit = (e: React.SyntheticEvent) => {
    e.preventDefault();
    handleAnswer(
      prompt.kind === 'hostKey'
        ? { action: 'accept' }
        : { action: 'text', value: questions.map((_, i) => texts[i] ?? '') },
    );
  };

  return (
    <div className="bg-card/80 absolute inset-0 grid place-items-center overflow-y-auto p-3">
      <form
        ref={form}
        role="dialog"
        aria-label={title}
        className="border-base-300 bg-card flex w-full max-w-100 flex-col gap-3 rounded-2xl border p-5 shadow-xl"
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            handleAnswer({ action: 'cancel' });
          }
        }}
      >
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {prompt.kind === 'hostKey' && (
          <>
            <p className="text-muted">{t.terminal.newHostBody}</p>
            <dl className="bg-subtle grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl p-3 text-xs">
              <dt>{t.vault.address}</dt>
              <dd className="font-mono break-all select-text">
                {prompt.address}:{prompt.port}
              </dd>
              <dt>{t.terminal.keyType}</dt>
              <dd className="font-mono">{prompt.algorithm}</dd>
              <dt>{t.terminal.fingerprint}</dt>
              <dd className="font-mono break-all select-text">{prompt.fingerprint}</dd>
            </dl>
          </>
        )}
        {prompt.kind === 'password' && (
          <p className={prompt.retry ? 'text-error' : 'text-muted'} role={prompt.retry ? 'alert' : undefined}>
            {prompt.retry ? t.terminal.wrongPassword : `${prompt.username}@${prompt.address}`}
          </p>
        )}
        {prompt.kind === 'questions' && (
          <p className="text-muted">
            {prompt.username}@{prompt.address}
          </p>
        )}
        {prompt.kind !== 'hostKey' && prompt.reason && (
          <p className="text-muted">{t.terminal.reasons[prompt.reason]}</p>
        )}
        {prompt.kind === 'questions' && prompt.instructions && (
          <p className="text-muted whitespace-pre-wrap">{prompt.instructions}</p>
        )}
        {questions.map((question, i) => (
          <TextField
            key={i}
            type={question.echo ? 'text' : 'password'}
            label={question.text.trim().replace(/:$/, '')}
            value={texts[i] ?? ''}
            onChange={(value) => setTexts((prev) => questions.map((_, at) => (at === i ? value : (prev[at] ?? ''))))}
          />
        ))}
        <div className="mt-1 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => handleAnswer({ action: 'cancel' })}>
            {t.common.cancel}
          </Button>
          <Button type="submit" variant="primary">
            {prompt.kind === 'hostKey' ? t.terminal.trust : t.terminal.continue}
          </Button>
        </div>
      </form>
    </div>
  );
}
