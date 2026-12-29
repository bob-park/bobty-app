interface Size {
  width: number;
  height: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Between an anchor and its list. */
const GAP = 4;
/** To the edges of the window. */
const MARGIN = 8;

/** The option a key moves to. `current` is -1 while none is marked. `undefined` for any other key. */
export function stepOption(count: number, current: number, key: string): number | undefined {
  if (count === 0) {
    return undefined;
  }

  switch (key) {
    case 'ArrowDown':
      return (current + 1) % count;
    case 'ArrowUp':
      return current <= 0 ? count - 1 : current - 1;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return undefined;
  }
}

/** Below the anchor, or above it when it only fits there or there is more room. */
export function placeBelow(anchor: Box, size: Size, view: Size) {
  const below = view.height - anchor.bottom - GAP - MARGIN;
  const above = anchor.top - GAP - MARGIN;
  const isAbove = size.height > below && above > below;
  const maxHeight = isAbove ? above : below;

  return {
    left: Math.max(MARGIN, Math.min(anchor.left, view.width - size.width - MARGIN)),
    top: isAbove ? anchor.top - GAP - Math.min(size.height, maxHeight) : anchor.bottom + GAP,
    maxHeight,
  };
}

/** At a point, moved left and up as far as needed to stay inside. */
export function placeAt(point: { x: number; y: number }, size: Size, view: Size) {
  const inside = (start: number, length: number, room: number) =>
    Math.max(MARGIN, Math.min(start, room - length - MARGIN));

  return {
    left: inside(point.x, size.width, view.width),
    top: inside(point.y, size.height, view.height),
    maxHeight: view.height - 2 * MARGIN,
  };
}
