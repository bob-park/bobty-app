import { useId, useRef, useState } from 'react';

import Field, { CONTROL, FOCUS_RING } from '@/shared/components/form/Field';
import Listbox from '@/shared/components/form/Listbox';
import Icon from '@/shared/components/icons/Icon';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { stepOption } from '@/utils/listbox';

import cx from 'classnames';

const MAX_TAGS = 20;
const MAX_TAG_CHARS = 32;

interface TagInputProps {
  value: string[];
  suggestions: string[];
  onChange: (tags: string[]) => void;
}

export default function TagInput({ value, suggestions, onChange }: TagInputProps) {
  // ref
  const box = useRef<HTMLDivElement>(null);

  // state
  const [text, setText] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [marked, setMarked] = useState(-1);

  // hooks
  const { t } = useI18n();
  const id = useId();

  // handle
  const has = (tags: string[], tag: string) => tags.some((v) => v.toLowerCase() === tag.toLowerCase());
  const options = suggestions
    .filter((tag) => tag.toLowerCase().includes(text.trim().toLowerCase()) && !has(value, tag))
    .map((tag) => ({ value: tag, label: tag }));
  const showsList = isOpen && options.length > 0;
  const handleAdd = (raw: string) => {
    const tags = [...value];

    // Pasted text may hold several.
    for (const tag of raw.split(',').map((part) => part.trim())) {
      if (tag && tags.length < MAX_TAGS && !has(tags, tag)) {
        tags.push(tag);
      }
    }

    setText('');
    setMarked(-1);

    if (tags.length > value.length) {
      onChange(tags);
    }
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) {
      return;
    }

    const to = e.key.startsWith('Arrow') ? stepOption(options.length, showsList ? marked : -1, e.key) : undefined;

    if (to !== undefined) {
      e.preventDefault();
      setMarked(to);
      setIsOpen(true);
    } else if (e.key === 'Escape' && showsList) {
      // Only the list, not the panel around it.
      e.stopPropagation();
      setIsOpen(false);
    } else if (e.key === 'Enter' && showsList && options[marked]) {
      e.preventDefault();
      handleAdd(options[marked].value);
    } else if ((e.key === 'Enter' && text.trim()) || e.key === ',') {
      e.preventDefault();
      handleAdd(text);
    } else if (e.key === 'Backspace' && !text) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <Field id={id} label={t.vault.tags} hint={t.vault.tagsHint}>
      <div ref={box} className={cx(CONTROL, FOCUS_RING, 'flex min-h-8 flex-wrap items-center gap-1 py-1 pr-2 pl-1.5')}>
        {value.map((tag) => (
          <span
            key={tag}
            className="bg-subtle flex max-w-full items-center gap-0.5 rounded-lg py-0.5 pr-0.5 pl-2 text-xs"
          >
            <span className="truncate" data-tip={tag}>
              {tag}
            </span>
            <button
              type="button"
              aria-label={t.vault.removeTag(tag)}
              className="text-muted hover:text-base-content cursor-pointer rounded p-0.5"
              onClick={() => onChange(value.filter((v) => v !== tag))}
            >
              <Icon name="close" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={text}
          role="combobox"
          aria-expanded={showsList}
          aria-controls={showsList ? `${id}-list` : undefined}
          aria-activedescendant={showsList && marked >= 0 ? `${id}-list-${marked}` : undefined}
          maxLength={MAX_TAG_CHARS}
          autoComplete="off"
          aria-describedby={`${id}-note`}
          className="min-w-20 flex-1 bg-transparent px-1.5 outline-none"
          onChange={(e) => {
            setText(e.target.value);
            setMarked(-1);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          onClick={() => setIsOpen(true)}
          onBlur={() => {
            setIsOpen(false);
            handleAdd(text);
          }}
        />
      </div>
      {showsList && (
        <Listbox
          id={`${id}-list`}
          label={t.vault.tags}
          anchor={box}
          options={options}
          marked={marked}
          onMark={setMarked}
          onPick={handleAdd}
          onClose={() => setIsOpen(false)}
        />
      )}
    </Field>
  );
}
