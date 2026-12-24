import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import Popover from '@/shared/components/Popover';
import type { IconName } from '@/shared/components/icons/Icon';
import Icon from '@/shared/components/icons/Icon';
import { stepOption } from '@/utils/listbox';

import cx from 'classnames';

import Field, { CONTROL } from './Field';

export interface PickOption {
  value: string;
  label: string;
  detail?: string;
  icon?: IconName;
}

interface SearchSelectProps {
  label: string;
  value: string;
  /** Text on the closed control. */
  display: string;
  /** Already filtered by `query`. */
  options: PickOption[];
  query: string;
  /** Also called with an empty query when the list closes. */
  onQuery: (query: string) => void;
  searchLabel: string;
  emptyText: string;
  hint?: string;
  error?: string;
  onChange: (value: string) => void;
}

/** A `Select` with a search field above its list. */
export default function SearchSelect({
  label,
  value,
  display,
  options,
  query,
  onQuery,
  searchLabel,
  emptyText,
  hint,
  error,
  onChange,
}: SearchSelectProps) {
  // ref
  const button = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // state
  const [isOpen, setIsOpen] = useState(false);
  /** Where the arrow keys or the pointer went. Empty after opening and typing. */
  const [moved, setMoved] = useState<number>();

  // hooks
  const id = useId();

  // useEffect
  useEffect(() => {
    if (isOpen) {
      const marked = search.current?.getAttribute('aria-activedescendant');

      document.getElementById(marked ?? '')?.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, moved, query]);

  // useLayoutEffect
  useLayoutEffect(() => {
    if (isOpen) {
      search.current?.focus({ preventScroll: true });
    }
  }, [isOpen]);

  // Never shorter while open, or the search field would jump when the list lies above the control.
  useLayoutEffect(() => {
    if (list.current) {
      list.current.style.minHeight = `${list.current.offsetHeight}px`;
    }
  });

  // handle
  const chosen = query.trim() ? 0 : options.findIndex((o) => o.value === value);
  // -1 only without options: a sync may shorten the list.
  const marked = Math.min(moved ?? Math.max(chosen, 0), options.length - 1);
  const handleOpen = () => {
    setMoved(undefined);
    setIsOpen(true);
  };
  const handleClose = () => {
    setIsOpen(false);
    onQuery('');
  };
  /** By key or pick: the focus goes back to the control. */
  const handleReturn = () => {
    button.current?.focus();
    handleClose();
  };
  const handlePick = (next: string) => {
    handleReturn();

    if (next !== value) {
      onChange(next);
    }
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      // Belongs to the input method, not to the panel around it either.
      e.stopPropagation();

      return;
    }

    if (e.key === 'Tab') {
      // The browser goes on from the control.
      handleReturn();
    } else if (e.key === 'Escape') {
      // Only the list, not the panel or dialog around it.
      e.preventDefault();
      e.stopPropagation();
      handleReturn();
    } else if (e.key === 'Enter') {
      // Without an option too, or it would submit the form.
      e.preventDefault();

      if (marked >= 0) {
        handlePick(options[marked].value);
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setMoved(stepOption(options.length, marked, e.key));
    }
  };

  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <button
        ref={button}
        type="button"
        id={id}
        // The label alone would hide the value from a screen reader.
        aria-label={`${label}: ${display}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-invalid={!!error}
        aria-describedby={`${id}-note`}
        className={cx(CONTROL, 'flex h-8 cursor-pointer items-center gap-2 text-left')}
        onClick={() => (isOpen ? handleReturn() : handleOpen())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            handleOpen();
          }
        }}
      >
        <span className="min-w-0 flex-1 truncate" title={display}>
          {display}
        </span>
        <span className="text-muted -mr-0.5">
          <Icon name="down" />
        </span>
      </button>
      {isOpen && (
        <Popover anchor={button} matchWidth onClose={handleClose}>
          <label className="border-divider text-muted flex h-9 items-center gap-2 border-b px-3">
            <Icon name="search" />
            <input
              ref={search}
              role="combobox"
              aria-label={searchLabel}
              aria-expanded
              aria-controls={`${id}-list`}
              aria-activedescendant={marked >= 0 ? `${id}-list-${marked}` : undefined}
              value={query}
              placeholder={searchLabel}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="text-base-content placeholder:text-muted min-w-0 flex-1 bg-transparent outline-none"
              onChange={(e) => {
                setMoved(undefined);
                onQuery(e.target.value);
              }}
              onKeyDown={handleKeyDown}
            />
          </label>
          {/* As wide as the control, whatever the names: typing must not resize it. */}
          <div
            ref={list}
            className="max-h-60 w-0 min-w-full overflow-y-auto p-1.5"
            // The search field keeps the focus.
            onMouseDown={(e) => e.preventDefault()}
          >
            <div id={`${id}-list`} role="listbox" aria-label={label}>
              {options.map((option, i) => (
                <div
                  key={option.value}
                  id={`${id}-list-${i}`}
                  role="option"
                  aria-selected={option.value === value}
                  className={cx(
                    'flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5',
                    i === marked && 'bg-accent-subtle',
                    option.value === value && 'font-semibold',
                  )}
                  onPointerMove={() => i !== marked && setMoved(i)}
                  onClick={() => handlePick(option.value)}
                >
                  {option.icon && <Icon name={option.icon} />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" title={option.label}>
                      {option.label}
                    </span>
                    {option.detail && (
                      <span className={cx('block truncate text-xs font-normal', i !== marked && 'text-muted')}>
                        {option.detail}
                      </span>
                    )}
                  </span>
                  {option.value === value && <Icon name="check" />}
                </div>
              ))}
            </div>
            {/* Mounted while the list is open, so the change of its text is announced. */}
            <p role="status" className={cx('text-muted', options.length === 0 && 'px-2.5 py-1.5')}>
              {options.length === 0 && emptyText}
            </p>
          </div>
        </Popover>
      )}
    </Field>
  );
}
