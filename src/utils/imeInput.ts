const HANGUL = /^[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]$/;
const DEL = '\x7f';

/**
 * macOS WebKit sends no composition events for Korean. A syllable starts as `insertText` and is then
 * rewritten in place by `insertReplacementText`, which xterm.js ignores. `input` tells whether it
 * took the event; the rest is the terminal's.
 */
export function createHangulInput(emit: (text: string) => void) {
  // The syllable being rewritten, and whether it still is what the shell has before its cursor.
  let last = '';
  let isOpen = false;

  return {
    input(inputType: string, data: string | null) {
      if (!data || !HANGUL.test(data)) {
        return false;
      }

      if (inputType === 'insertText') {
        emit(data);
      } else if (inputType === 'insertReplacementText') {
        if (data === last) {
          return true;
        }

        // shortcut: a rewrite is sent as backspace + syllable, which a program that does not edit a
        // line (vim's normal mode) reads as keys; hold the syllable back and draw it here if that bites.
        emit(isOpen ? DEL + data : data);
      } else {
        return false;
      }

      last = data;
      isOpen = true;

      return true;
    },
    /** Something else went to the shell: a backspace would no longer remove the syllable. */
    commit() {
      isOpen = false;
    },
  };
}
