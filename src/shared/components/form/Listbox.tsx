import { useEffect } from 'react';

import Popover from '@/shared/components/Popover';
import Icon from '@/shared/components/icons/Icon';

import cx from 'classnames';

interface ListboxProps {
  id: string;
  label: string;
  anchor: React.RefObject<HTMLElement | null>;
  options: { value: string; label: string }[];
  /** The chosen value. */
  value?: string;
  /** The option the keyboard is on, or -1. The anchor names it with `aria-activedescendant`. */
  marked: number;
  onMark: (index: number) => void;
  onPick: (value: string) => void;
  onClose: () => void;
}

/** The open list of a dropdown. The anchor keeps the focus and handles the keys. */
export default function Listbox({ id, label, anchor, options, value, marked, onMark, onPick, onClose }: ListboxProps) {
  // useEffect
  useEffect(() => {
    document.getElementById(`${id}-${marked}`)?.scrollIntoView({ block: 'nearest' });
  }, [id, marked]);

  return (
    <Popover
      id={id}
      role="listbox"
      aria-label={label}
      anchor={anchor}
      matchWidth
      className="p-1.5"
      onClose={onClose}
      // The anchor keeps the focus.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
    >
      {options.map((option, i) => (
        <div
          key={option.value}
          id={`${id}-${i}`}
          role="option"
          aria-selected={option.value === value}
          className={cx(
            'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5',
            i === marked && 'bg-accent-subtle',
            option.value === value && 'font-semibold',
          )}
          onPointerMove={() => i !== marked && onMark(i)}
          onClick={() => onPick(option.value)}
        >
          <span className="min-w-0 flex-1 truncate">{option.label}</span>
          {option.value === value && <Icon name="check" />}
        </div>
      ))}
    </Popover>
  );
}
