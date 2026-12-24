import { useId, useRef, useState } from 'react';

import Icon from '@/shared/components/icons/Icon';
import { findByText, stepOption } from '@/utils/listbox';

import cx from 'classnames';

import Field, { CONTROL } from './Field';
import Listbox from './Listbox';

/** Letters typed within this time belong together. */
const TYPING_MS = 700;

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
  // ref
  const button = useRef<HTMLButtonElement>(null);
  const typed = useRef({ text: '', at: 0 });

  // state
  const [isOpen, setIsOpen] = useState(false);
  const [marked, setMarked] = useState(-1);

  // hooks
  const id = useId();

  // handle
  const chosen = options.findIndex((o) => o.value === value);
  const handleOpen = () => {
    // WebKit doesn't focus a button that is clicked.
    button.current?.focus();
    setMarked(Math.max(chosen, 0));
    setIsOpen(true);
  };
  const handlePick = (next: string) => {
    setIsOpen(false);

    if (next !== value) {
      onChange(next);
    }
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey) {
      return;
    }

    const isTyping = e.timeStamp - typed.current.at < TYPING_MS;
    const to = stepOption(options.length, marked, e.key);

    if (e.key === 'Tab') {
      setIsOpen(false);

      return;
    }

    if (e.key === 'Escape') {
      if (!isOpen) {
        return;
      }

      // Only the list, not the panel around it.
      e.stopPropagation();
      setIsOpen(false);
    } else if (e.key === 'Enter' || (e.key === ' ' && !isTyping)) {
      if (isOpen && options[marked]) {
        handlePick(options[marked].value);
      } else {
        handleOpen();
      }
    } else if (to !== undefined) {
      if (isOpen) {
        setMarked(to);
      } else {
        handleOpen();
      }
    } else if (e.key.length === 1) {
      const text = (isTyping ? typed.current.text : '') + e.key;
      const from = isOpen ? marked : chosen;
      // More letters of one word may stay on the same option.
      const found = findByText(
        options.map((o) => o.label),
        text,
        text.length > 1 ? from - 1 + options.length : Math.max(from, 0),
      );

      typed.current = { text, at: e.timeStamp };

      if (!isOpen) {
        handleOpen();
      }

      if (found >= 0) {
        setMarked(found);
      }
    } else {
      return;
    }

    e.preventDefault();
  };

  return (
    <Field id={id} label={label} hint={hint} error={error} className={className}>
      <button
        ref={button}
        type="button"
        role="combobox"
        id={id}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? `${id}-list` : undefined}
        aria-activedescendant={isOpen && marked >= 0 ? `${id}-list-${marked}` : undefined}
        aria-invalid={!!error}
        aria-describedby={`${id}-note`}
        className={cx(CONTROL, 'flex h-8 cursor-pointer items-center gap-2 text-left')}
        onClick={() => (isOpen ? setIsOpen(false) : handleOpen())}
        onKeyDown={handleKeyDown}
        onBlur={() => setIsOpen(false)}
      >
        <span className="min-w-0 flex-1 truncate">{options[chosen]?.label}</span>
        <span className="text-muted -mr-0.5">
          <Icon name="down" />
        </span>
      </button>
      {isOpen && (
        <Listbox
          id={`${id}-list`}
          label={label}
          anchor={button}
          options={options}
          value={value}
          marked={marked}
          onMark={setMarked}
          onPick={handlePick}
          onClose={() => setIsOpen(false)}
        />
      )}
    </Field>
  );
}
