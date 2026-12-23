import { useRef, useState } from 'react';

import ConfirmDialog from '@/shared/components/ConfirmDialog';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

/** The item open in an `EditorPanel`. Opening another one with unsaved edits asks first. */
export default function useEditor<T extends object>() {
  // ref
  const dirty = useRef(false);

  // state
  const [editing, setEditing] = useState<{ item: T | 'new' }>();
  const [next, setNext] = useState<{ item: T | 'new' }>();

  // hooks
  const { t } = useI18n();

  // handle
  const handleShow = (value?: { item: T | 'new' }) => {
    dirty.current = false;
    setNext(undefined);
    setEditing(value);
  };
  const handleOpen = (item: T | 'new') => (dirty.current ? setNext({ item }) : handleShow({ item }));

  return {
    editing: editing?.item,
    open: handleOpen,
    close: () => handleShow(),
    markDirty: () => {
      dirty.current = true;
    },
    discardDialog: next && (
      <ConfirmDialog
        title={t.vault.discardTitle}
        confirmLabel={t.vault.discard}
        danger
        onConfirm={() => handleShow(next)}
        onClose={() => setNext(undefined)}
      />
    ),
  };
}
