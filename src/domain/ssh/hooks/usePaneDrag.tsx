import type { DragOver } from '@/domain/ssh/store/ssh.state';
import { useStore } from '@/shared/store/rootStore';
import { dropEdge } from '@/utils/splitTree';

/** A pointer that moved less is a click. */
const THRESHOLD = 6;

function targetAt(x: number, y: number, kind: 'tab' | 'pane'): DragOver | undefined {
  const element = document.elementFromPoint(x, y);

  if (kind === 'pane') {
    return element?.closest('[data-top-bar]') ? { topBar: true } : undefined;
  }

  const pane = element?.closest<HTMLElement>('[data-pane-id]');

  if (!pane) {
    return undefined;
  }

  const rect = pane.getBoundingClientRect();
  const edge = dropEdge((x - rect.left) / rect.width, (y - rect.top) / rect.height);

  return edge && { paneId: pane.dataset.paneId!, edge };
}

/**
 * Drags a tab onto a pane edge, or a pane header onto the top bar. Pointer events, because Tauri's
 * file drop turns HTML5 drag and drop off on Windows.
 */
export default function usePaneDrag(source: { kind: 'tab' | 'pane'; id: string }) {
  // store
  const setDrag = useStore((s) => s.setDrag);
  const moveTab = useStore((s) => s.moveTab);
  const detachPane = useStore((s) => s.detachPane);

  // handle
  const handlePointerDown = (down: React.PointerEvent) => {
    if (down.button !== 0 || (down.target as HTMLElement).closest('[data-no-drag]')) {
      return;
    }

    const listeners = new AbortController();
    const { signal } = listeners;
    let over: DragOver | undefined;
    let isDragging = false;
    const handleEnd = () => {
      listeners.abort();
      setDrag(undefined);
    };

    window.addEventListener(
      'pointermove',
      (e) => {
        isDragging ||= Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > THRESHOLD;

        if (isDragging) {
          over = targetAt(e.clientX, e.clientY, source.kind);
          setDrag({ ...source, over });
        }
      },
      { signal },
    );
    window.addEventListener(
      'pointerup',
      () => {
        handleEnd();

        if (!isDragging || !over) {
          return;
        }

        if (over.topBar) {
          detachPane(source.id);
        } else if (over.paneId && over.edge) {
          moveTab(source.id, over.paneId, over.edge);
        }
      },
      { signal },
    );
    window.addEventListener('pointercancel', handleEnd, { signal });
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          handleEnd();
        }
      },
      { signal, capture: true },
    );
  };

  return { handlePointerDown };
}
