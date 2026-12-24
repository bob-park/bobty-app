import { useState } from 'react';

import type { Group } from '@/domain/vault/apis/groups.dto';
import type { Host } from '@/domain/vault/apis/hosts.dto';
import { useGroupDelete, useGroupSave } from '@/domain/vault/queries/groups';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import TextField from '@/shared/components/form/TextField';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { folderPathName } from '@/utils/folderTree';

interface FolderNameDialogProps {
  /** Without an id a new one, inside `parentId`. */
  folder: { id?: string; name: string; parentId?: string };
  groups: Group[];
  onSaved: (group: Group) => void;
  onClose: () => void;
}

export function FolderNameDialog({ folder, groups, onSaved, onClose }: FolderNameDialogProps) {
  // state
  const [name, setName] = useState(folder.name);

  // hooks
  const { t } = useI18n();

  // queries
  const { saveGroup, isLoading } = useGroupSave({ onSuccess: onSaved });

  // handle
  // A sync may have moved it since the dialog opened.
  const { parentId } = groups.find((g) => g.id === folder.id) ?? folder;
  const path = folder.id ? undefined : folderPathName(groups, parentId);
  const handleConfirm = () => {
    if (!isLoading) {
      saveGroup({ id: folder.id, name, parentId });
    }
  };

  return (
    <ConfirmDialog
      title={folder.id ? t.vault.renameFolder : t.vault.newFolder}
      confirmLabel={t.common.save}
      disabled={!name.trim()}
      onConfirm={handleConfirm}
      onClose={onClose}
    >
      <TextField
        label={t.vault.name}
        hint={path && t.vault.newFolderIn(path)}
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
  onDeleted: () => void;
  onClose: () => void;
}

export function FolderDeleteDialog({ folder, groups, hosts, onDeleted, onClose }: FolderDeleteDialogProps) {
  // hooks
  const { t } = useI18n();

  // queries
  const { deleteGroup, isLoading } = useGroupDelete({ onSuccess: onDeleted });

  // handle
  const folders = groups.filter((g) => g.parentId === folder.id).length;
  const servers = hosts.filter((h) => h.groupId === folder.id).length;
  const target = groups.find((g) => g.id === folder.parentId)?.name;
  const handleConfirm = () => {
    if (!isLoading) {
      deleteGroup(folder.id);
    }
  };

  return (
    <ConfirmDialog
      title={t.vault.deleteTitle(folder.name)}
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
