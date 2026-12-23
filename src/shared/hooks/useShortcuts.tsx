import { useEffect, useRef } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import { SHORTCUTS_QUERY_KEY, useShortcutPrefs } from '@/domain/settings/queries/settings';
import type { ActionId, Overrides } from '@/utils/shortcuts';
import { ACTIONS, comboFromEvent } from '@/utils/shortcuts';

import { listen } from '@tauri-apps/api/event';

/** Return `false` to let the key through, as if there were no shortcut. */
type Handlers = Partial<Record<ActionId, () => unknown>>;

/** Where typing belongs to the page. The terminal's own hidden textarea doesn't count. */
function isFormFocused() {
  const element = document.activeElement;

  return (
    !!document.querySelector('dialog[open]') ||
    !!element?.closest('[role="dialog"]') ||
    (!!element?.matches('input, textarea, select') && !element.closest('.xterm'))
  );
}

/** Runs this window's shortcuts. Every other key goes on to the terminal. */
export default function useShortcuts(handlers: Handlers) {
  // ref
  const latest = useRef(handlers);

  // hooks
  const queryClient = useQueryClient();

  // queries
  const { shortcuts } = useShortcutPrefs();

  // useEffect
  useEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    // The settings window changed them.
    const unlisten = listen<Overrides>('settings://shortcuts-changed', (e) =>
      queryClient.setQueryData(SHORTCUTS_QUERY_KEY, e.payload),
    );

    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [queryClient]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // On Windows AltGr looks like Ctrl+Alt but types a character.
      if (e.getModifierState('AltGraph') || (e.target as HTMLElement).closest?.('[data-recording]')) {
        return;
      }

      const combo = comboFromEvent(e);
      const action = combo && ACTIONS.find((id) => shortcuts[id] === combo);
      const handler = action && latest.current[action];

      if (!handler || (isFormFocused() && action !== 'search' && action !== 'closePane')) {
        return;
      }

      // A held key must not close one pane after another.
      if (!e.repeat && handler() === false) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });

    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [shortcuts]);
}
