import type { FilePaneState } from '@/domain/files/hooks/useFilePane';
import type { Side } from '@/domain/files/store/files.state';
import { useStore } from '@/shared/store/rootStore';
import { startPointerDrag } from '@/utils/pointerDrag';
import { select } from '@/utils/selection';

/** Drags the selected rows of one pane onto the other. */
export default function useFileDrag(from: Side, pane: FilePaneState, onDrop: (sources: string[]) => void) {
  // store
  const setFileDrag = useStore((s) => s.setFileDrag);

  // handle
  const handlePointerDown = (down: React.PointerEvent) => {
    const path = (down.target as HTMLElement).closest<HTMLElement>('[data-path]')?.dataset.path;

    if (down.button !== 0 || path === undefined) {
      return;
    }

    const sources = pane.selection.paths.includes(path) ? pane.selection.paths : [path];
    let isDragging = false;
    let isOver = false;

    startPointerDrag(down, {
      onMove: (e) => {
        if (!isDragging) {
          isDragging = true;

          if (sources.length === 1) {
            pane.setSelection(select(pane.selection, pane.paths, path, 'one'));
          }
        }

        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop-side]');
        const side = target?.dataset.dropSide;

        isOver = side !== undefined && side !== from;
        setFileDrag({
          count: sources.length,
          over: isOver ? (side as Side) : undefined,
          at: { x: e.clientX, y: e.clientY },
        });
      },
      onDrop: () => {
        // The click that ends a drag isn't a click on a row.
        const swallow = (e: MouseEvent) => e.stopPropagation();

        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }));

        if (isOver) {
          onDrop(sources);
        }
      },
      onEnd: () => setFileDrag(undefined),
    });
  };

  return { handlePointerDown };
}
