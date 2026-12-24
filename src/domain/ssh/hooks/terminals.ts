/** What a shortcut can do with a terminal pane. */
export interface TerminalHandle {
  /** Clears the screen and scrollback, keeps the line being typed, sends nothing. */
  clear: () => void;
  selection: () => string;
  paste: (text: string) => void;
  /** Types the command and Enter. */
  run: (command: string) => void;
  focus: () => void;
}

/** Mounted terminals by pane id. */
export const terminals = new Map<string, TerminalHandle>();
