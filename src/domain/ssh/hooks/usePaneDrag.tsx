import type { DragOver } from '@/domain/ssh/store/ssh.state';
import { useStore } from '@/shared/store/rootStore';
import { startPointerDrag } from '@/utils/pointerDrag';
import { dropEdge } from '@/utils/splitTree';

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

/** Drags a tab onto a pane edge, or a pane header onto the top bar. */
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

    let over: DragOver | undefined;

    startPointerDrag(down, {
      onMove: (e) => {
        over = targetAt(e.clientX, e.clientY, source.kind);
        setDrag({ ...source, over });
      },
      onDrop: () => {
        if (over?.topBar) {
          detachPane(source.id);
        } else if (over?.paneId && over.edge) {
          moveTab(source.id, over.paneId, over.edge);
        }
      },
      onEnd: () => setDrag(undefined),
    });
  };

  return { handlePointerDown };
}
