import { useState } from 'react';

import type { Snippet } from '@/domain/vault/apis/snippets.dto';
import EditorPanel from '@/domain/vault/components/EditorPanel';
import { useSnippetSave } from '@/domain/vault/queries/snippets';
import TextArea from '@/shared/components/form/TextArea';
import TextField from '@/shared/components/form/TextField';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

interface SnippetEditorProps {
  /** Empty adds a snippet. */
  snippet?: Snippet;
  onDirty: () => void;
  onSaved: () => void;
  onClose: () => void;
}

export default function SnippetEditor({ snippet, onDirty, onSaved, onClose }: SnippetEditorProps) {
  // state
  const [name, setName] = useState(snippet?.name ?? '');
  const [command, setCommand] = useState(snippet?.command ?? '');
  const [showErrors, setShowErrors] = useState(false);

  // hooks
  const { t } = useI18n();

  // queries
  const { saveSnippet, isLoading } = useSnippetSave({ onSuccess: onSaved });

  // handle
  const required = (value: string) => (showErrors && !value.trim() ? t.vault.required : undefined);
  const handleSubmit = () => {
    setShowErrors(true);

    if (name.trim() && command.trim() && !isLoading) {
      saveSnippet({ id: snippet?.id, basedOn: snippet?.updatedAt, name, command });
    }
  };

  return (
    <EditorPanel
      title={snippet ? t.vault.editSnippet : t.vault.addSnippet}
      onSubmit={handleSubmit}
      onClose={onClose}
      footer={
        <>
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={isLoading}>
            {t.common.save}
          </Button>
        </>
      }
    >
      <TextField
        label={t.vault.name}
        value={name}
        autoFocus
        error={required(name)}
        onChange={(value) => {
          onDirty();
          setName(value);
        }}
      />
      <TextArea
        label={t.vault.command}
        value={command}
        rows={10}
        error={required(command)}
        onChange={(value) => {
          onDirty();
          setCommand(value);
        }}
      />
    </EditorPanel>
  );
}
