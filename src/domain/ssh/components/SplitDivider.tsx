import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import type { Divider } from '@/utils/splitTree';

import cx from 'classnames';

const percent = (fraction: number) => `${fraction * 100}%`;

/** The line between two sides of a split. Drag it, or focus it and use the arrow keys. */
export default function SplitDivider({ id, dir, rect, ratio }: Divider) {
  // store
  const setSplitRatio = useStore((s) => s.setSplitRatio);

  // hooks
  const { t } = useI18n();

  // handle
  const isRow = dir === 'row';
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
      return;
    }

    const layer = e.currentTarget.parentElement!.getBoundingClientRect();
    const at = isRow
      ? ((e.clientX - layer.left) / layer.width - rect.left) / rect.width
      : ((e.clientY - layer.top) / layer.height - rect.top) / rect.height;

    setSplitRatio(id, at);
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const by = { [isRow ? 'ArrowLeft' : 'ArrowUp']: -0.05, [isRow ? 'ArrowRight' : 'ArrowDown']: 0.05 }[e.key];

    if (by) {
      e.preventDefault();
      setSplitRatio(id, ratio + by);
    }
  };

  return (
    <div
      role="separator"
      data-hover
      tabIndex={0}
      aria-label={t.terminal.divider}
      aria-orientation={isRow ? 'vertical' : 'horizontal'}
      aria-valuemin={10}
      aria-valuemax={90}
      aria-valuenow={Math.round(ratio * 100)}
      className={cx(
        'hover:bg-base-300 absolute z-10 touch-none rounded-full',
        isRow ? '-ml-1 w-2 cursor-col-resize' : '-mt-1 h-2 cursor-row-resize',
      )}
      style={
        isRow
          ? { left: percent(rect.left + rect.width * ratio), top: percent(rect.top), height: percent(rect.height) }
          : { top: percent(rect.top + rect.height * ratio), left: percent(rect.left), width: percent(rect.width) }
      }
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={handlePointerMove}
      onKeyDown={handleKeyDown}
    />
  );
}
