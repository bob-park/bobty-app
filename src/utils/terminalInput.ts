/**
 * Sends typed text one call at a time, joining what is typed meanwhile. Calls to Rust that run
 * side by side could arrive in another order.
 */
export function createInputQueue(send: (text: string) => Promise<unknown>) {
  let waiting = '';
  let isSending = false;

  return async (text: string) => {
    waiting += text;

    if (isSending) {
      return;
    }

    isSending = true;

    while (waiting) {
      const next = waiting;

      waiting = '';

      try {
        await send(next);
      } catch {
        // The session is gone; its pane shows why.
      }
    }

    isSending = false;
  };
}

const PASTE_END = '\x1b[201~';

/** What a terminal sends to run `command`. `bracketed`: the shell asked to be told about pastes. */
export function runInput(command: string, bracketed: boolean) {
  let text = command.replace(/[\r\n]+$/, '').replace(/\r?\n/g, '\r');

  if (!bracketed) {
    return `${text}\r`;
  }

  // Would end the paste early. Removing one may leave another.
  while (text.includes(PASTE_END)) {
    text = text.replaceAll(PASTE_END, '');
  }

  return `\x1b[200~${text}${PASTE_END}\r`;
}

/** An exit this long after the last key is still the user's, also on a slow server. */
const EXIT_MS = 10_000;

/** The user ended the session, e.g. with `exit`: nothing is left to read or to reconnect. */
export function endedByUser(code: string | undefined, typedAt: number | undefined, now: number) {
  return !code && typedAt !== undefined && now - typedAt < EXIT_MS;
}
