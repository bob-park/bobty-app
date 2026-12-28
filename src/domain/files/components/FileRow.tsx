import { memo } from 'react';

import type { FileEntry } from '@/domain/files/apis/files.dto';
import Icon from '@/shared/components/icons/Icon';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { formatModified, formatSize } from '@/utils/fileList';

import cx from 'classnames';

interface FileRowProps {
  id: string;
  entry: FileEntry;
  isSelected: boolean;
  isFocused: boolean;
  /** Name and size only. */
  compact?: boolean;
}

/** The pane handles clicks and keys, so thousands of rows stay cheap. */
export default memo(function FileRow({ id, entry, isSelected, isFocused, compact }: FileRowProps) {
  // hooks
  const { t, locale } = useI18n();

  return (
    <div
      id={id}
      role="option"
      aria-selected={isSelected}
      data-path={entry.path}
      className={cx(
        'flex h-7.5 flex-none items-center gap-2 rounded-lg px-2.5 [contain-intrinsic-size:auto_30px] [content-visibility:auto]',
        isSelected ? 'bg-accent-subtle' : 'hover:bg-subtle',
        isFocused && 'group-focus-visible/list:outline-primary -outline-offset-2 group-focus-visible/list:outline-2',
      )}
    >
      <Icon name={entry.leadsToFolder ? 'folder' : 'file'} />
      <span className="min-w-0 flex-1 truncate" title={entry.name}>
        {entry.name}
        {entry.kind === 'link' && <span className="ml-1.5 text-[11px]">({t.files.link})</span>}
      </span>
      {!compact && (
        <span className="w-30 flex-none truncate text-xs @max-[360px]:hidden">
          {formatModified(entry.modified, locale)}
        </span>
      )}
      <span className="w-18 flex-none text-right text-xs tabular-nums">
        {!entry.leadsToFolder && formatSize(entry.size, locale)}
      </span>
    </div>
  );
});
