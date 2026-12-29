import { useRef, useState } from 'react';

import type { Group } from '@/domain/vault/apis/groups.dto';
import type { Host } from '@/domain/vault/apis/hosts.dto';
import { useGroupDelete, useGroupSave } from '@/domain/vault/queries/groups';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import TextField from '@/shared/components/form/TextField';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { folderContent, folderPathName } from '@/utils/folderTree';

interface FolderNameDialogProps {
  /** Without an id a new one, inside `parentId`. */
  folder: { id?: string; name: string; parentId?: string };
  groups: Group[];
  onSaved: (group: Group) => void;
  onClose: () => void;
}

export function FolderNameDialog({ folder, groups, onSaved, onClose }: FolderNameDialogProps) {
  // ref
  const input = useRef<HTMLInputElement>(null);

  // state
  const [name, setName] = useState(folder.name);
  const [showErrors, setShowErrors] = useState(false);

  // hooks
  const { t } = useI18n();

  // queries
  const { saveGroup, isLoading } = useGroupSave({ onSuccess: onSaved });

  // handle
  // A sync may have moved it since the dialog opened.
  const { parentId } = groups.find((g) => g.id === folder.id) ?? folder;
  const path = folder.id ? undefined : folderPathName(groups, parentId);
  const handleConfirm = () => {
    setShowErrors(true);

    if (!name.trim()) {
      input.current?.focus();
    } else if (!isLoading) {
      saveGroup({ id: folder.id, name, parentId });
    }
  };

  return (
    <ConfirmDialog
      title={folder.id ? t.vault.renameFolder : t.vault.newFolder}
      confirmLabel={t.common.save}
      onConfirm={handleConfirm}
      onClose={onClose}
    >
      <TextField
        ref={input}
        label={t.vault.name}
        hint={path && t.vault.newFolderIn(path)}
        error={showErrors && !name.trim() ? t.vault.required : undefined}
        value={name}
        autoFocus
        onChange={setName}
      />
    </ConfirmDialog>
  );
}

interface FolderDeleteDialogProps {
  folder: Group;
  groups: Group[];
  hosts: Host[];
  /** Gets the folder its contents went to; empty for the top level. */
  onDeleted: (parentId?: string) => void;
  onClose: () => void;
}

export function FolderDeleteDialog({ folder, groups, hosts, onDeleted, onClose }: FolderDeleteDialogProps) {
  // ref
  // The list may no longer have the folder when the deletion is done.
  const parentId = useRef<string>(undefined);

  // hooks
  const { t } = useI18n();

  // queries
  const { deleteGroup, isLoading } = useGroupDelete({ onSuccess: () => onDeleted(parentId.current) });

  // handle
  // A sync may have moved it since the dialog opened.
  const current = groups.find((g) => g.id === folder.id) ?? folder;
  const folders = groups.filter((g) => g.parentId === folder.id).length;
  const servers = hosts.filter((h) => h.groupId === folder.id).length;
  const target = groups.find((g) => g.id === current.parentId)?.name;
  const handleConfirm = () => {
    if (!isLoading) {
      parentId.current = current.parentId;
      deleteGroup(folder.id);
    }
  };

  return (
    <ConfirmDialog
      title={t.vault.deleteTitle(current.name)}
      confirmLabel={t.common.delete}
      icon="trash"
      danger
      onConfirm={handleConfirm}
      onClose={onClose}
    >
      {folders + servers > 0 ? t.vault.deleteFolderBody(folders, servers, target) : t.vault.deleteEmptyFolderBody}
    </ConfirmDialog>
  );
}

interface FolderDuplicateDialogProps {
  folder: Group;
  groups: Group[];
  hosts: Host[];
  onConfirm: () => void;
  onClose: () => void;
}

/** Asks first, because deleting the copy again would leave its servers behind. */
export function FolderDuplicateDialog({ folder, groups, hosts, onConfirm, onClose }: FolderDuplicateDialogProps) {
  // hooks
  const { t } = useI18n();

  // handle
  const { folders, servers, lost } = folderContent(groups, hosts, folder.id);

  return (
    <ConfirmDialog
      title={t.vault.duplicateFolderTitle(folder.name)}
      confirmLabel={t.vault.duplicate}
      icon="copy"
      onConfirm={onConfirm}
      onClose={onClose}
    >
      {t.vault.duplicateFolderBody(folders, servers)}
      {lost > 0 && <p className="mt-2">{t.vault.duplicateFolderLost(lost)}</p>}
    </ConfirmDialog>
  );
}
