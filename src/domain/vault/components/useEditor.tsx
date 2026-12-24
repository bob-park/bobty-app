import { useRef, useState } from 'react';

import ConfirmDialog from '@/shared/components/ConfirmDialog';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

/** The item open in an `EditorPanel`. Leaving unsaved edits for something else asks first. */
export default function useEditor<T extends object>() {
  // ref
  const dirty = useRef(false);

  // state
  const [editing, setEditing] = useState<{ item: T | 'new' }>();
  const [form, setForm] = useState(0);
  const [next, setNext] = useState<{ go: () => void }>();

  // hooks
  const { t } = useI18n();

  // handle
  const handleShow = (value?: { item: T | 'new' }) => {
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
    open: (item: T | 'new') => handleLeave(() => handleShow({ item })),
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
