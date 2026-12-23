import { useId } from 'react';

import cx from 'classnames';

import Field, { CONTROL } from './Field';

type TextFieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  label: string;
  hint?: string;
  error?: string;
  onChange: (value: string) => void;
  ref?: React.Ref<HTMLInputElement>;
};

export default function TextField({ label, hint, error, className, onChange, ...props }: TextFieldProps) {
  // hooks
  const id = useId();

  return (
    <Field id={id} label={label} hint={hint} error={error} className={className}>
      <input
        type="text"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        {...props}
        id={id}
        aria-invalid={!!error}
        aria-describedby={`${id}-note`}
        className={cx(CONTROL, 'h-8')}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}
