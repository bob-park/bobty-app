import { useId, useState } from 'react';

import type { Folder } from '@/domain/files/apis/files.dto';
import { useFolderFind } from '@/domain/files/queries/files';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { errorMessage } from '@/utils/errorMessage';

import cx from 'classnames';

interface PathFieldProps {
  hostId?: string;
  folder?: Folder;
  onOpen: (path: string) => void;
}

/** Shows the path of a pane. Another one typed over it opens on Enter. */
export default function PathField({ hostId, folder, onOpen }: PathFieldProps) {
  // state
  const [draft, setDraft] = useState<string>();

  // hooks
  const { t } = useI18n();
  const id = useId();

  // queries
  const { findFolder, isLoading, error, reset } = useFolderFind(hostId, {
    onSuccess: (path) => {
      setDraft(undefined);
      onOpen(path);
    },
  });

  // handle
  const handleReset = () => {
    setDraft(undefined);
    reset();
  };
  const handleSubmit = (e: React.SyntheticEvent) => {
    e.preventDefault();

    if (folder && draft?.trim() && !isLoading) {
      findFolder({ folder: folder.path, text: draft });
    }
  };

  return (
    <form className="relative min-w-0 flex-1" onSubmit={handleSubmit}>
      <input
        type="text"
        value={draft ?? folder?.shown ?? ''}
        placeholder={folder && t.files.drives}
        title={folder?.shown}
        disabled={!folder}
        aria-label={t.files.path}
        aria-invalid={!!error}
        aria-describedby={error && `${id}-note`}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        className={cx(
          'hover:bg-subtle hover:text-base-content focus:bg-subtle focus:text-base-content placeholder:text-muted h-7.5 w-full truncate rounded-xl px-1.5 font-mono text-xs transition-colors duration-175',
          draft === undefined && 'text-muted',
        )}
        onMouseDown={(e) => {
          // Like the address bar of a browser: the first click selects all of it.
          if (document.activeElement !== e.currentTarget) {
            e.preventDefault();
            e.currentTarget.focus();
          }
        }}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          reset();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            handleReset();
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => {
          // Still the active element: only the window lost the focus, maybe to copy a path elsewhere.
          if (document.activeElement !== e.currentTarget) {
            handleReset();
          }
        }}
      />
      {error && (
        <p
          id={`${id}-note`}
          role="alert"
          className="enter-fade border-base-300 bg-card text-error absolute top-full left-0 z-10 mt-1 rounded-xl border px-2.5 py-1.5 text-xs shadow-xl"
        >
          {error.code === 'NOT_FOUND' ? t.files.noSuchPath : errorMessage(error, t.errors)}
        </p>
      )}
    </form>
  );
}
