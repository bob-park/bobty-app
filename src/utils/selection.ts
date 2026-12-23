/** Selected rows of a list. Plain data, so it survives a refresh of the list. */
export interface Selection {
  paths: string[];
  /** Where a range starts. */
  anchor?: string;
  /** The row the keyboard is on. */
  focus?: string;
}

export const NOTHING: Selection = { paths: [] };

function range(paths: string[], from: string | undefined, to: string): string[] {
  const start = Math.max(0, paths.indexOf(from ?? ''));
  const end = paths.indexOf(to);

  return paths.slice(Math.min(start, end), Math.max(start, end) + 1);
}

/** `paths` is the list as shown. `toggle` is ⌘/Ctrl, `range` is Shift. */
export function select(state: Selection, paths: string[], path: string, mode: 'one' | 'toggle' | 'range'): Selection {
  switch (mode) {
    case 'one':
      return { paths: [path], anchor: path, focus: path };
    case 'toggle': {
      const isSelected = state.paths.includes(path);

      return {
        paths: isSelected ? state.paths.filter((p) => p !== path) : [...state.paths, path],
        anchor: path,
        focus: path,
      };
    }
    case 'range':
      return { paths: range(paths, state.anchor, path), anchor: state.anchor ?? paths[0], focus: path };
  }
}

/** Arrow keys. Stops at both ends. */
export function moveSelection(state: Selection, paths: string[], by: 1 | -1, extend: boolean): Selection {
  if (paths.length === 0) {
    return NOTHING;
  }

  const at = paths.indexOf(state.focus ?? '');
  const next = at < 0 ? (by === 1 ? 0 : paths.length - 1) : Math.min(paths.length - 1, Math.max(0, at + by));

  return select(state, paths, paths[next], extend && at >= 0 ? 'range' : 'one');
}

export function selectAll(paths: string[]): Selection {
  return { paths, anchor: paths[0], focus: paths.at(-1) };
}

/** Without the rows that are gone. */
export function keepExisting(state: Selection, paths: string[]): Selection {
  const existing = new Set(paths);

  if (state.paths.every((p) => existing.has(p)) && (!state.focus || existing.has(state.focus))) {
    return state;
  }

  const kept = (path?: string) => (path && existing.has(path) ? path : undefined);

  return { paths: state.paths.filter((p) => existing.has(p)), anchor: kept(state.anchor), focus: kept(state.focus) };
}
