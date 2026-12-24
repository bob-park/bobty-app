import type { SidebarLimits } from '@/utils/sidebar';

import cx from 'classnames';

interface SidebarDividerProps {
  /** The sidebar's edge it sits on. */
  edge: 'left' | 'right';
  width: number;
  limits: SidebarLimits;
  label: string;
  onChange: (width: number) => void;
}

/** Drag it, or focus it and use the arrow keys. Double-click resets the sidebar's width. */
export default function SidebarDivider({ edge, width, limits, label, onChange }: SidebarDividerProps) {
  // handle
  const outwards = edge === 'right' ? 1 : -1;
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      const sidebar = e.currentTarget.parentElement!.getBoundingClientRect();

      onChange(edge === 'right' ? e.clientX - sidebar.left : sidebar.right - e.clientX);
    }
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -10, ArrowRight: 10 }[e.key];

    if (by) {
      e.preventDefault();
      onChange(width + by * outwards);
    }
  };

  return (
    <div
      role="separator"
      data-hover
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      aria-valuenow={width}
      className={cx(
        'hover:bg-base-300 absolute inset-y-0 z-10 w-2 cursor-col-resize touch-none rounded-full',
        edge === 'right' ? '-right-2' : '-left-2',
      )}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={handlePointerMove}
      onDoubleClick={() => onChange(limits.initial)}
      onKeyDown={handleKeyDown}
    />
  );
}
