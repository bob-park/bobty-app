const HANGUL = /^[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+$/;
const DEL = '\x7f';

/**
 * macOS WebKit sends no composition events for Korean. A syllable starts as `insertText` and is then
 * rewritten in place by `insertReplacementText`, which xterm.js ignores. `input` tells whether it
 * took the event; the rest is the terminal's.
 */
export function createHangulInput(emit: (text: string) => void) {
  // Whether the hangul sent last still is what the shell has before its cursor.
  let isOpen = false;

  return {
    /** `replaced`: what an `insertReplacementText` stood in for, see `replacedText`. */
    input(inputType: string, data: string, replaced?: string) {
      if (inputType === 'insertText' && data.length === 1 && HANGUL.test(data)) {
        emit(data);
      } else if (inputType === 'insertReplacementText' && replaced && HANGUL.test(replaced)) {
        // shortcut: a rewrite is sent as backspaces + the new text, which a program that does not edit
        // a line (vim's normal mode) reads as keys; hold the syllable back and draw it here if that bites.
        if (data === replaced) {
          return true;
        }

        emit(isOpen ? DEL.repeat(replaced.length) + data : data);
      } else {
        return false;
      }

      isOpen = true;

      return true;
    },
    /** Something else went to the shell: a backspace would no longer remove the syllable. */
    commit() {
      isOpen = false;
    },
  };
}

/** What `data` replaced at the end of a field that held `before` and now holds `after`. */
export function replacedText(before: string, after: string, data: string) {
  const kept = after.length - data.length;

  if (kept < 0 || !after.endsWith(data) || !before.startsWith(after.slice(0, kept))) {
    return undefined;
  }

  return before.slice(kept);
}

interface KeyDown {
  key: string;
  keyCode: number;
  isComposing: boolean;
}

/**
 * The key behind a hangul `input` event. xterm.js would compare the field around it on a timer and,
 * when the next key wins that race, send the field's text a second time.
 */
export function isHangulKeyDown(e: KeyDown) {
  return e.keyCode === 229 && !e.isComposing && (e.key === 'Backspace' || HANGUL.test(e.key));
}
