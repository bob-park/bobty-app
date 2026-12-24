import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { placeBelow } from '@/utils/listbox';

const DELAY_MS = 400;

interface Tip {
  text: string;
  anchor: HTMLElement;
}

/** Shows the `data-tip` text of what the pointer or the keyboard is on. Mount once per window. */
export default function TooltipLayer() {
  // ref
  const box = useRef<HTMLDivElement>(null);

  // state
  const [tip, setTip] = useState<Tip>();

  // useEffect
  useEffect(() => {
    const listeners = new AbortController();
    const options = { signal: listeners.signal, capture: true };
    let timer: number | undefined;
    let on: HTMLElement | null = null;
    const show = (anchor: HTMLElement) => {
      if (anchor.isConnected && anchor.dataset.tip) {
        setTip({ text: anchor.dataset.tip, anchor });
      }
    };
    const hide = () => {
      clearTimeout(timer);
      setTip(undefined);
    };
    const tipped = (e: Event) => (e.target as Element).closest?.<HTMLElement>('[data-tip]') ?? null;

    document.addEventListener(
      'pointerover',
      (e) => {
        const anchor = e.pointerType === 'touch' ? null : tipped(e);

        if (anchor === on) {
          return;
        }

        on = anchor;
        hide();

        if (anchor) {
          timer = window.setTimeout(() => show(anchor), DELAY_MS);
        }
      },
      options,
    );
    document.documentElement.addEventListener(
      'pointerleave',
      () => {
        on = null;
        hide();
      },
      { signal: listeners.signal },
    );
    document.addEventListener(
      'focusin',
      (e) => {
        const anchor = tipped(e);

        hide();

        if (anchor?.matches(':focus-visible')) {
          show(anchor);
        }
      },
      options,
    );
    document.addEventListener('focusout', hide, options);
    document.addEventListener('pointerdown', hide, options);
    document.addEventListener('scroll', hide, options);
    document.addEventListener('keydown', hide, options);

    return () => {
      clearTimeout(timer);
      listeners.abort();
    };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;

    if (!tip || !el) {
      return;
    }

    el.showPopover();

    const rect = tip.anchor.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = el;
    const { top, left } = placeBelow(
      // Centered on the control.
      {
        left: (rect.left + rect.right - width) / 2,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      },
      { width, height },
      { width: window.innerWidth, height: window.innerHeight },
    );

    Object.assign(el.style, { left: `${left}px`, top: `${top}px` });
  }, [tip]);

  if (!tip) {
    return null;
  }

  return (
    <div
      ref={box}
      // A new one per control, so it always lies on top.
      key={tip.text}
      popover="manual"
      role="tooltip"
      className="enter-fade bg-neutral text-neutral-content pointer-events-none fixed inset-auto m-0 max-w-64 rounded-lg px-2 py-1 text-xs"
    >
      {tip.text}
    </div>
  );
}
