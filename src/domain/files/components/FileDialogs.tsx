import { useState } from 'react';

import type { FileEntry } from '@/domain/files/apis/files.dto';
import { useFileRename, useFolderCreate, useRemoteDelete } from '@/domain/files/queries/files';
import type { AppError } from '@/shared/api/common.dto';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import TextField from '@/shared/components/form/TextField';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { errorMessage } from '@/utils/errorMessage';

interface NameDialogProps {
  hostId?: string;
  /** Where a new folder goes. */
  folder: string;
  /** Rename this instead. */
  entry?: FileEntry;
  onClose: () => void;
}

export function NameDialog({ hostId, folder, entry, onClose }: NameDialogProps) {
  // state
  const [name, setName] = useState(entry?.name ?? '');
  const [error, setError] = useState<AppError>();

  // hooks
  const { t } = useI18n();

  // queries
  const create = useFolderCreate(hostId, { onSuccess: onClose, onError: setError });
  const rename = useFileRename(hostId, { onSuccess: onClose, onError: setError });

  // handle
  const handleConfirm = () => {
    // The button stays enabled meanwhile, so the focus isn't lost when the name is refused.
    if (create.isLoading || rename.isLoading) {
      return;
    }

    if (!entry) {
      create.createFolder({ folder, name });
    } else if (name === entry.name) {
      onClose();
    } else {
      rename.renameFile({ path: entry.path, name });
    }
  };

  return (
    <ConfirmDialog
      title={entry ? t.files.rename : t.files.newFolder}
      confirmLabel={t.common.save}
      disabled={!name.trim()}
      onConfirm={handleConfirm}
      onClose={onClose}
    >
      <TextField
        label={t.files.name}
        value={name}
        autoFocus
        error={error && errorMessage(error, t.errors)}
        onChange={(value) => {
          setName(value);
          setError(undefined);
        }}
      />
    </ConfirmDialog>
  );
}

export function DeleteDialog({
  hostId,
  entries,
  onClose,
}: {
  hostId: string;
  entries: FileEntry[];
  onClose: () => void;
}) {
  // state
  const [error, setError] = useState<AppError>();

  // hooks
  const { t } = useI18n();

  // queries
  const { deleteRemote, isLoading } = useRemoteDelete(hostId, { onSuccess: onClose, onError: setError });

  return (
    <ConfirmDialog
      title={t.files.deleteTitle(entries[0].name, entries.length)}
      confirmLabel={isLoading ? t.files.deleting : t.common.delete}
      icon="trash"
      danger
      disabled={isLoading}
      onConfirm={() => deleteRemote(entries.map((e) => e.path))}
      onClose={onClose}
    >
      <p>{t.files.deleteBody}</p>
      {error && (
        <p role="alert" className="text-error mt-2">
          {errorMessage(error, t.errors)}
        </p>
      )}
    </ConfirmDialog>
  );
}
