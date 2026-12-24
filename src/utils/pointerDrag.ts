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
  let hasMoved = false;
  let isDragging = false;
  const handleEnd = () => {
    listeners.abort();
    onEnd();
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      hasMoved = true;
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
  // The release was missed: a native menu took it, or this is already the next press. Not told by
  // `buttons`: WebKit reads them late, so the last move before a release can come without one.
  window.addEventListener('contextmenu', handleEnd, { signal, capture: true });
  // Not reached by the press that started the drag: it has passed the capture phase of the window.
  window.addEventListener('pointerdown', handleEnd, { signal, capture: true });
  // WebKit still counts the pointer as pressed, so there the next press is a pointermove and a
  // mousedown, without a pointerdown. The mousedown of the starting press comes before any move.
  window.addEventListener('mousedown', () => hasMoved && handleEnd(), { signal, capture: true });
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

/** The click that ends a drag, also a cancelled one, must not open or connect anything. */
export function swallowClick() {
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  const swallow = (e: Event) => e.stopPropagation();

  window.addEventListener('click', swallow, options);
  window.addEventListener('dblclick', swallow, options);
  window.addEventListener('pointerdown', () => listeners.abort(), options);
  // Enter and Space also click. Not told by a `detail` of 0: WebKit gives that after a slow drag too.
  window.addEventListener('keydown', () => listeners.abort(), options);
}
