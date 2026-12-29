import { useEffect, useRef } from 'react';

import Popover from '@/shared/components/Popover';
import type { IconName } from '@/shared/components/icons/Icon';
import Icon from '@/shared/components/icons/Icon';
import { stepOption } from '@/utils/listbox';

import cx from 'classnames';
import { flushSync } from 'react-dom';

export interface MenuItem {
  icon: IconName;
  label: string;
  danger?: boolean;
  onPick: () => void;
}

interface MenuProps {
  title: string;
  subtitle: string;
  /** An address, in the font for code. */
  mono?: boolean;
  /** The large ones at the top. */
  quick: MenuItem[];
  /** A line is drawn between groups. */
  groups: MenuItem[][];
  /** The `...` button: a press on it doesn't count as outside. */
  anchor: HTMLElement;
  at: { x: number; y: number };
  onClose: () => void;
}

const FOCUS = 'cursor-pointer focus:bg-accent-subtle focus-visible:-outline-offset-2';
/** Red text is too faint on the usual color. */
const DANGER =
  'cursor-pointer text-error focus:bg-error focus:text-error-content focus-visible:outline-error-content focus-visible:-outline-offset-4';

const itemsOf = (element: HTMLElement | null) => [
  ...(element?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
];

/** What can be done with one item. Render it only while open, with a new `key` per opening. */
export default function Menu({ title, subtitle, mono, quick, groups, anchor, at, onClose }: MenuProps) {
  // ref
  const box = useRef<HTMLDivElement>(null);
  const button = useRef(anchor);

  // useEffect
  useEffect(() => {
    itemsOf(box.current)[0]?.focus({ preventScroll: true });
  }, []);

  // Set here, because several buttons may open the menu of one item.
  useEffect(() => {
    anchor.setAttribute('aria-expanded', 'true');

    return () => anchor.setAttribute('aria-expanded', 'false');
  }, [anchor]);

  // handle
  /** Closed at once: a move doesn't start under an open popover, and an editor remembers the focus. */
  const handleClose = () => {
    flushSync(onClose);
    // A tree has one tab stop, its row.
    (anchor.closest<HTMLElement>('[role="treeitem"]') ?? anchor).focus({ preventScroll: true });
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const items = itemsOf(box.current);
    const current = items.indexOf(document.activeElement as HTMLElement);
    const isQuick = current < quick.length;
    const key = isQuick && e.key === 'ArrowLeft' ? 'ArrowUp' : isQuick && e.key === 'ArrowRight' ? 'ArrowDown' : e.key;
    const to = stepOption(items.length, current, key);

    if (to !== undefined) {
      items[to].focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      handleClose();
    } else {
      return;
    }

    e.preventDefault();
    // Escape would also end a move that waits for its folder.
    e.stopPropagation();
  };
  const itemProps = ({ onPick }: MenuItem) => ({
    type: 'button' as const,
    role: 'menuitem',
    tabIndex: -1,
    // One mark for the pointer and the keyboard.
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => e.currentTarget.focus({ preventScroll: true }),
    onClick: () => {
      handleClose();
      onPick();
    },
  });

  return (
    <Popover
      anchor={button}
      at={at}
      role="menu"
      aria-label={title}
      className="w-59 p-1.5"
      onClose={onClose}
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      // A press on the title would take the focus, and with it the keys, out of the menu.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div ref={box} role="presentation">
        <div role="presentation" className="px-2.5 pt-1.5 pb-2">
          <b className="block truncate font-semibold" title={title}>
            {title}
          </b>
          <span className={cx('text-muted block truncate text-[11px]', mono && 'font-mono')} title={subtitle}>
            {subtitle}
          </span>
        </div>
        <div role="presentation" className="mb-1.5 grid grid-cols-3 gap-1">
          {quick.map((item) => (
            <button
              key={item.label}
              {...itemProps(item)}
              className={cx(
                'bg-subtle flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-[11px] leading-tight',
                FOCUS,
              )}
            >
              <Icon name={item.icon} />
              {item.label}
            </button>
          ))}
        </div>
        {groups.map((items, i) => (
          <div key={items[0].label} role="presentation">
            {i > 0 && <div role="separator" className="bg-divider mx-1 my-1.5 h-px" />}
            {items.map((item) => (
              <button
                key={item.label}
                {...itemProps(item)}
                className={cx(
                  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left',
                  item.danger ? DANGER : FOCUS,
                )}
              >
                <Icon name={item.icon} />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </Popover>
  );
}
