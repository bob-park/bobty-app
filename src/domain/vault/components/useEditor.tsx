import { useEffect, useRef, useState } from 'react';

import ConfirmDialog from '@/shared/components/ConfirmDialog';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

/** The element that opened the panel, and its place in its list for when it is gone. */
interface Opener {
  element: HTMLElement;
  list?: Element;
  index: number;
}

function openerOf(element?: Element): Opener | undefined {
  if (!(element instanceof HTMLElement) || element === document.body) {
    return undefined;
  }

  const item = element.closest('li') ?? undefined;
  const list = item?.parentElement ?? undefined;

  return { element, list, index: item && list ? [...list.children].indexOf(item) : 0 };
}

/** The opener, or the item that took its place in the same list. */
function returnTarget({ element, list, index }: Opener) {
  if (element.isConnected) {
    return element;
  }

  const items = list?.isConnected ? list.children : undefined;

  return items?.[Math.min(index, items.length - 1)]?.querySelector('button') ?? undefined;
}

/** The item open in an `EditorPanel`. Leaving unsaved edits for something else asks first. */
export default function useEditor<T extends object>() {
  // ref
  const dirty = useRef(false);
  const opener = useRef<Opener>(undefined);
  /** Set when the panel closes: the focus goes back once it has fallen to the page. */
  const isReturning = useRef(false);

  // state
  const [editing, setEditing] = useState<{ item: T | 'new' }>();
  const [form, setForm] = useState(0);
  const [next, setNext] = useState<{ go: () => void }>();

  // hooks
  const { t } = useI18n();

  // useEffect
  useEffect(() => {
    // A question still open (e.g. the delete that closed the panel) gives the focus back first.
    if (!isReturning.current || document.querySelector('dialog[open]')) {
      return;
    }

    isReturning.current = false;

    if (opener.current && (!document.activeElement || document.activeElement === document.body)) {
      returnTarget(opener.current)?.focus();
    }
  });

  // handle
  const handleShow = (value?: { item: T | 'new' }) => {
    isReturning.current = !value && !!editing;
    dirty.current = false;
    setNext(undefined);
    setForm((n) => n + 1);
    setEditing(value);
  };
  const handleLeave = (go: () => void) => (dirty.current ? setNext({ go }) : go());

  return {
    editing: editing?.item,
    /** The editor's `key`: a new form each time, even for the same item. */
    form,
    open: (item: T | 'new') => {
      const active = document.activeElement ?? undefined;
      // A form opened from the panel keeps the first opener, as the panel's buttons go away. WebKit doesn't focus a
      // clicked button, so there it may also be unknown.
      const element = (active?.closest('form') ? undefined : openerOf(active)) ?? (editing && opener.current);

      handleLeave(() => {
        opener.current = element;
        handleShow({ item });
      });
    },
    /** Runs `go` now, or after the user agrees to lose the edits. */
    leave: handleLeave,
    /** Shows `item` without asking, e.g. after saving. */
    replace: (item: T | 'new') => handleShow({ item }),
    /** Escape, × and Cancel: asks before losing unsaved edits. */
    close: () => handleLeave(() => handleShow()),
    /** Closes without asking, e.g. after saving or deleting. */
    dismiss: () => handleShow(),
    markDirty: () => {
      dirty.current = true;
    },
    discardDialog: next && (
      <ConfirmDialog
        title={t.vault.discardTitle}
        confirmLabel={t.vault.discard}
        danger
        onConfirm={() => {
          setNext(undefined);
          next.go();
        }}
        onClose={() => setNext(undefined)}
      />
    ),
  };
}
