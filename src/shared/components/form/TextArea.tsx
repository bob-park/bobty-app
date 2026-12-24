import { useId, useState } from 'react';

import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

import cx from 'classnames';

import Field, { CONTROL } from './Field';

type TextAreaProps = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & {
  label: string;
  hint?: string;
  error?: string;
  /** Hidden until the user presses its show button. */
  secret?: boolean;
  /** Called when the show button reveals the value. */
  onShow?: () => void;
  onChange: (value: string) => void;
};

/** Monospace, for commands and keys. */
export default function TextArea({ label, hint, error, secret, className, onShow, onChange, ...props }: TextAreaProps) {
  // state
  const [isShown, setIsShown] = useState(false);

  // hooks
  const { t } = useI18n();
  const id = useId();

  return (
    <Field id={id} label={label} hint={hint} error={error} className={className}>
      <div className="relative">
        <textarea
          rows={6}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          {...props}
          id={id}
          aria-invalid={!!error}
          aria-describedby={`${id}-note`}
          className={cx(
            CONTROL,
            'block resize-y py-2 font-mono text-xs',
            secret && 'pr-9',
            secret && !isShown && props.value && 'text-dots',
          )}
          onChange={(e) => onChange(e.target.value)}
        />
        {secret && (
          <IconButton
            icon={isShown ? 'eyeOff' : 'eye'}
            label={isShown ? t.common.hide(label) : t.common.show(label)}
            className="absolute top-0.5 right-0.5 size-7!"
            onClick={() => {
              if (!isShown) {
                onShow?.();
              }

              setIsShown(!isShown);
            }}
          />
        )}
      </div>
    </Field>
  );
}
