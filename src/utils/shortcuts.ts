export const ACTIONS = [
  'search',
  'clear',
  'copy',
  'paste',
  'duplicateTab',
  'nextTab',
  'prevTab',
  'splitRight',
  'splitDown',
  'nextPane',
  'prevPane',
  'detachPane',
  'joinTab',
  'closePane',
  'toggleSidebar',
] as const;

export type ActionId = (typeof ACTIONS)[number];
export type Platform = 'mac' | 'windows';
/** Modifiers in a fixed order, then `KeyboardEvent.code`: `Shift+Meta+KeyK`. */
export type Combo = string;
/** Only what differs from the defaults. `null` means no shortcut. Stored names may be unknown. */
// eslint-disable-next-line @rushstack/no-new-null -- stored as JSON, which has no undefined
export type Overrides = Record<string, Combo | null>;
export type Shortcuts = Partial<Record<ActionId, Combo>>;

const DEFAULTS: Record<Platform, Record<ActionId, Combo>> = {
  mac: {
    search: 'Meta+KeyK',
    clear: 'Shift+Meta+KeyK',
    copy: 'Meta+KeyC',
    paste: 'Meta+KeyV',
    duplicateTab: 'Meta+KeyT',
    nextTab: 'Shift+Meta+BracketRight',
    prevTab: 'Shift+Meta+BracketLeft',
    splitRight: 'Meta+KeyD',
    splitDown: 'Shift+Meta+KeyD',
    nextPane: 'Meta+BracketRight',
    prevPane: 'Meta+BracketLeft',
    detachPane: 'Shift+Meta+KeyO',
    joinTab: 'Shift+Meta+KeyJ',
    closePane: 'Meta+KeyW',
    toggleSidebar: 'Meta+KeyB',
  },
  windows: {
    search: 'Ctrl+Shift+KeyK',
    clear: 'Ctrl+Shift+KeyL',
    copy: 'Ctrl+Shift+KeyC',
    paste: 'Ctrl+Shift+KeyV',
    duplicateTab: 'Ctrl+Shift+KeyT',
    nextTab: 'Ctrl+Tab',
    prevTab: 'Ctrl+Shift+Tab',
    splitRight: 'Ctrl+Shift+KeyD',
    splitDown: 'Ctrl+Shift+KeyE',
    nextPane: 'Alt+Shift+BracketRight',
    prevPane: 'Alt+Shift+BracketLeft',
    detachPane: 'Ctrl+Shift+KeyO',
    joinTab: 'Ctrl+Shift+KeyJ',
    closePane: 'Ctrl+Shift+KeyW',
    toggleSidebar: 'Ctrl+Shift+KeyB',
  },
};

/** Taken by the app menu or the system before a page can act on them. */
const RESERVED: Record<Platform, Combo[]> = {
  mac: [
    ...['KeyQ', 'KeyH', 'KeyM', 'Comma', 'KeyC', 'KeyV', 'KeyX', 'KeyA', 'KeyZ'].map((code) => `Meta+${code}`),
    'Shift+Meta+KeyZ',
    'Alt+Meta+KeyH',
    'Ctrl+Meta+KeyF',
  ],
  windows: ['Ctrl+Comma', 'Alt+F4'],
};

const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'];

const SYMBOLS: Record<Platform, Record<string, string>> = {
  mac: { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' },
  windows: { Meta: 'Win' },
};

const KEYS: Record<string, string> = {
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  Backquote: '`',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Equal: '=',
  Minus: '-',
  Period: '.',
  Quote: "'",
  Semicolon: ';',
  Slash: '/',
};

type KeyInput = Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'code' | 'key'>;

/** Uses the key position, so it works with the Korean input source on. */
export function comboFromEvent(e: KeyInput): Combo | undefined {
  if (!e.code || ['Control', 'Alt', 'AltGraph', 'Shift', 'Meta', 'CapsLock', 'Fn'].includes(e.key)) {
    return undefined;
  }

  const held = [e.ctrlKey, e.altKey, e.shiftKey, e.metaKey];

  return [...MODIFIERS.filter((_, i) => held[i]), e.code].join('+');
}

export function resolveShortcuts(platform: Platform, overrides: Overrides) {
  return Object.fromEntries(
    ACTIONS.map((action) => [
      action,
      action in overrides ? (overrides[action] ?? undefined) : DEFAULTS[platform][action],
    ]),
  ) as Shortcuts;
}

export function defaultShortcut(platform: Platform, action: ActionId) {
  return DEFAULTS[platform][action];
}

/** Another action that uses `combo`. */
export function findConflict(shortcuts: Shortcuts, action: ActionId, combo: Combo) {
  return ACTIONS.find((other) => other !== action && shortcuts[other] === combo);
}

export function checkCombo(platform: Platform, action: ActionId, combo: Combo) {
  if (!/(Ctrl|Alt|Meta)\+/.test(combo)) {
    return 'noModifier';
  }

  // The Edit menu's own copy and paste do the same thing.
  if (RESERVED[platform].includes(combo) && combo !== DEFAULTS[platform][action]) {
    return 'reserved';
  }

  return /^Ctrl\+Key[A-Z]$/.test(combo) ? 'warnCtrlLetter' : 'ok';
}

/** Gives `action` the combo and takes it away from any other action. */
export function assignShortcut(platform: Platform, overrides: Overrides, action: ActionId, combo?: Combo): Overrides {
  const next = resolveShortcuts(platform, overrides);
  const other = combo && findConflict(next, action, combo);

  if (other) {
    next[other] = undefined;
  }

  next[action] = combo;

  return Object.fromEntries(
    ACTIONS.filter((id) => next[id] !== DEFAULTS[platform][id]).map((id) => [id, next[id] ?? null]),
  );
}

export function formatCombo(platform: Platform, combo: Combo) {
  const parts = combo.split('+');
  const code = parts.pop()!;
  const key = KEYS[code] ?? code.replace(/^(Key|Digit)/, '');

  return [...parts.map((part) => SYMBOLS[platform][part] ?? part), key].join(platform === 'mac' ? '' : '+');
}
