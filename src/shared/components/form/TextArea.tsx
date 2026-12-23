import { useId } from 'react';

import cx from 'classnames';

import Field, { CONTROL } from './Field';

type TextAreaProps = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & {
  label: string;
  hint?: string;
  error?: string;
  onChange: (value: string) => void;
};

/** Monospace, for commands and keys. */
export default function TextArea({ label, hint, error, className, onChange, ...props }: TextAreaProps) {
  // hooks
  const id = useId();

  return (
    <Field id={id} label={label} hint={hint} error={error} className={className}>
      <textarea
        rows={6}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        {...props}
        id={id}
        aria-invalid={!!error}
        aria-describedby={`${id}-note`}
        className={cx(CONTROL, 'resize-y py-2 font-mono text-xs')}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}
