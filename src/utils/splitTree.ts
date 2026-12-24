/** Panes of one tab: a binary tree of splits. */
export type Layout =
  | { type: 'pane'; id: string }
  | { type: 'split'; id: string; dir: 'row' | 'column'; ratio: number; a: Layout; b: Layout };

export type Edge = 'left' | 'right' | 'top' | 'bottom';

/** Fractions of the whole area, 0 to 1. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Divider {
  id: string;
  dir: 'row' | 'column';
  /** The area the split divides. */
  rect: Rect;
  ratio: number;
}

const FULL: Rect = { left: 0, top: 0, width: 1, height: 1 };

/** Splits the pane and puts `added` on the given side. */
export function insertAt(tree: Layout, paneId: string, edge: Edge, added: Layout, splitId: string): Layout {
  if (tree.type === 'split') {
    return {
      ...tree,
      a: insertAt(tree.a, paneId, edge, added, splitId),
      b: insertAt(tree.b, paneId, edge, added, splitId),
    };
  }

  if (tree.id !== paneId) {
    return tree;
  }

  const dir = edge === 'left' || edge === 'right' ? 'row' : 'column';
  const [a, b] = edge === 'left' || edge === 'top' ? [added, tree] : [tree, added];

  return { type: 'split', id: splitId, dir, ratio: 0.5, a, b };
}

/** The other side takes the space. `undefined` when nothing is left. */
export function removePane(tree: Layout, paneId: string): Layout | undefined {
  if (tree.type === 'pane') {
    return tree.id === paneId ? undefined : tree;
  }

  const a = removePane(tree.a, paneId);
  const b = removePane(tree.b, paneId);

  return a && b ? { ...tree, a, b } : (a ?? b);
}

export function setRatio(tree: Layout, splitId: string, ratio: number): Layout {
  if (tree.type === 'pane') {
    return tree;
  }

  if (tree.id === splitId) {
    return { ...tree, ratio: Math.min(0.9, Math.max(0.1, ratio)) };
  }

  return { ...tree, a: setRatio(tree.a, splitId, ratio), b: setRatio(tree.b, splitId, ratio) };
}

/** Left to right, top to bottom. */
export function paneIds(tree: Layout): string[] {
  return tree.type === 'pane' ? [tree.id] : [...paneIds(tree.a), ...paneIds(tree.b)];
}

function sides(tree: Extract<Layout, { type: 'split' }>, r: Rect): [Rect, Rect] {
  if (tree.dir === 'row') {
    const width = r.width * tree.ratio;

    return [
      { ...r, width },
      { ...r, left: r.left + width, width: r.width - width },
    ];
  }

  const height = r.height * tree.ratio;

  return [
    { ...r, height },
    { ...r, top: r.top + height, height: r.height - height },
  ];
}

export function paneRects(tree: Layout, rect: Rect = FULL): Record<string, Rect> {
  if (tree.type === 'pane') {
    return { [tree.id]: rect };
  }

  const [a, b] = sides(tree, rect);

  return { ...paneRects(tree.a, a), ...paneRects(tree.b, b) };
}

export function dividers(tree: Layout, rect: Rect = FULL): Divider[] {
  if (tree.type === 'pane') {
    return [];
  }

  const [a, b] = sides(tree, rect);

  return [{ id: tree.id, dir: tree.dir, rect, ratio: tree.ratio }, ...dividers(tree.a, a), ...dividers(tree.b, b)];
}

/** Where a drop at (x, y), as fractions of the pane, would split it. The middle is no drop. */
export function dropEdge(x: number, y: number): Edge | undefined {
  const distances: [Edge, number][] = [
    ['left', x],
    ['right', 1 - x],
    ['top', y],
    ['bottom', 1 - y],
  ];
  const [edge, distance] = distances.reduce((min, d) => (d[1] < min[1] ? d : min));

  return distance <= 0.3 ? edge : undefined;
}
