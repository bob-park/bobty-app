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
