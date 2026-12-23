/** A pointer that moved less is a click. */
const THRESHOLD = 6;

interface PointerDrag {
  onMove: (e: PointerEvent) => void;
  onDrop: () => void;
  /** Always, before `onDrop`. */
  onEnd: () => void;
}

/**
 * Follows a drag from its pointerdown. Escape cancels. Pointer events, because Tauri's file drop
 * turns HTML5 drag and drop off on Windows.
 */
export function startPointerDrag(down: React.PointerEvent, { onMove, onDrop, onEnd }: PointerDrag) {
  const listeners = new AbortController();
  const { signal } = listeners;
  let isDragging = false;
  const handleEnd = () => {
    listeners.abort();
    onEnd();
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      isDragging ||= Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > THRESHOLD;

      if (isDragging) {
        onMove(e);
      }
    },
    { signal },
  );
  window.addEventListener(
    'pointerup',
    () => {
      handleEnd();

      if (isDragging) {
        onDrop();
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
}
