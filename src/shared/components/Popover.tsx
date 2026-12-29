import { useEffect, useLayoutEffect, useRef } from 'react';

import { placeAt, placeBelow } from '@/utils/listbox';

import cx from 'classnames';

interface PopoverProps extends React.HTMLAttributes<HTMLDivElement> {
  anchor: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  /** At least as wide as the anchor. */
  matchWidth?: boolean;
  /** Opens here instead of under the anchor. */
  at?: { x: number; y: number };
}

/**
 * Something that opens under a control, over everything else, so no panel cuts it off. Render it only
 * while open, next to its anchor. A click elsewhere closes it; `Escape` is up to the anchor.
 */
export default function Popover({ anchor, onClose, matchWidth, at, className, children, ...props }: PopoverProps) {
  // ref
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);

  // useEffect
  useEffect(() => {
    close.current = onClose;
  });

  // Every render: a filtered list changes its height.
  useLayoutEffect(() => {
    const el = box.current!;
    const rect = anchor.current!.getBoundingClientRect();

    if (!el.matches(':popover-open')) {
      el.showPopover();
    }

    el.style.minWidth = matchWidth ? `${rect.width}px` : '';
    el.style.maxHeight = '';

    const size = { width: el.offsetWidth, height: el.offsetHeight };
    const view = { width: window.innerWidth, height: window.innerHeight };
    const { left, top, maxHeight } = at ? placeAt(at, size, view) : placeBelow(rect, size, view);

    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, maxHeight: `${maxHeight}px` });
  });

  useEffect(() => {
    const listeners = new AbortController();
    const options = { signal: listeners.signal, capture: true };
    const handleOutside = (e: Event) => {
      const target = e.target as Node;

      if (!box.current?.contains(target) && !anchor.current?.contains(target)) {
        close.current();
      }
    };

    window.addEventListener('pointerdown', handleOutside, options);
    // The anchor would move away from under it.
    window.addEventListener('scroll', handleOutside, options);
    window.addEventListener('resize', () => close.current(), options);

    return () => listeners.abort();
  }, [anchor]);

  return (
    <div
      ref={box}
      popover="manual"
      {...props}
      className={cx(
        'enter-fade border-base-300 bg-card text-base-content fixed inset-auto m-0 max-w-[90vw] overflow-y-auto rounded-2xl border shadow-xl',
        className,
      )}
    >
      {children}
    </div>
  );
}
