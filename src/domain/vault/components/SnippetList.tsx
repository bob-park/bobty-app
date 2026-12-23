import { useState } from 'react';

import type { Snippet } from '@/domain/vault/apis/snippets.dto';
import ListHeader from '@/domain/vault/components/ListHeader';
import SnippetEditor from '@/domain/vault/components/SnippetEditor';
import useEditor from '@/domain/vault/components/useEditor';
import { useSnippetDelete, useSnippets } from '@/domain/vault/queries/snippets';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

export default function SnippetList() {
  // state
  const [deleting, setDeleting] = useState<Snippet>();

  // hooks
  const { t } = useI18n();
  const { editing, open, close, markDirty, discardDialog } = useEditor<Snippet>();

  // queries
  const { snippets, isLoading } = useSnippets();
  const { deleteSnippet } = useSnippetDelete({ onSuccess: () => setDeleting(undefined) });

  // handle
  const handleDelete = () => {
    if (deleting) {
      close();
      deleteSnippet(deleting.id);
    }
  };

  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col">
        <ListHeader title={t.vault.snippets} description={t.vault.snippetsDescription}>
          <Button variant="primary" icon="plus" onClick={() => open('new')}>
            {t.vault.addSnippet}
          </Button>
        </ListHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {!isLoading && snippets.length === 0 && <p className="text-muted py-8 text-center">{t.vault.noSnippets}</p>}
          <ul className="bg-card overflow-hidden rounded-xl">
            {snippets.map((snippet) => (
              <li
                key={snippet.id}
                className="border-divider flex items-center gap-3 border-b px-3 py-2 last:border-b-0"
              >
                <span className="text-muted">
                  <Icon name="code" />
                </span>
                <div className="min-w-0 flex-1">
                  <b className="block truncate font-semibold">{snippet.name}</b>
                  <span className="text-muted block truncate font-mono text-xs">{snippet.command}</span>
                </div>
                <IconButton
                  icon="trash"
                  label={t.vault.deleteItem(snippet.name)}
                  onClick={() => setDeleting(snippet)}
                />
                <IconButton icon="edit" label={t.vault.editItem(snippet.name)} onClick={() => open(snippet)} />
              </li>
            ))}
          </ul>
        </div>
      </div>
      {editing && (
        <SnippetEditor
          key={editing === 'new' ? 'new' : editing.id}
          snippet={editing === 'new' ? undefined : editing}
          onDirty={markDirty}
          onClose={close}
        />
      )}
      {discardDialog}
      {deleting && (
        <ConfirmDialog
          title={t.vault.deleteTitle(deleting.name)}
          confirmLabel={t.common.delete}
          icon="trash"
          danger
          onConfirm={handleDelete}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </>
  );
}
