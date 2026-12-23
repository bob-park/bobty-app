import { useId } from 'react';

import Icon from '@/shared/components/icons/Icon';

import cx from 'classnames';

import Field, { CONTROL } from './Field';

interface SelectProps {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
  className?: string;
}

/** For long or growing lists. A fixed choice of 2 to 4 is a `Segmented`. */
export default function Select({ label, value, options, onChange, hint, error, className }: SelectProps) {
  // hooks
  const id = useId();

  return (
    <Field id={id} label={label} hint={hint} error={error} className={className}>
      <div className="relative">
        <select
          id={id}
          value={value}
          aria-invalid={!!error}
          aria-describedby={`${id}-note`}
          className={cx(CONTROL, 'h-8 appearance-none truncate pr-8')}
          onChange={(e) => onChange(e.target.value)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="text-muted pointer-events-none absolute top-2 right-2.5">
          <Icon name="down" />
        </span>
      </div>
    </Field>
  );
}
