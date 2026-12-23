import { useId, useState } from 'react';

import Field, { CONTROL, FOCUS_RING } from '@/shared/components/form/Field';
import Icon from '@/shared/components/icons/Icon';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

import cx from 'classnames';

const MAX_TAGS = 20;
const MAX_TAG_CHARS = 32;

interface TagInputProps {
  value: string[];
  suggestions: string[];
  onChange: (tags: string[]) => void;
}

export default function TagInput({ value, suggestions, onChange }: TagInputProps) {
  // state
  const [text, setText] = useState('');

  // hooks
  const { t } = useI18n();
  const id = useId();

  // handle
  const handleAdd = (raw: string) => {
    const tags = [...value];

    // Pasted text may hold several.
    for (const tag of raw.split(',').map((part) => part.trim())) {
      if (tag && tags.length < MAX_TAGS && !tags.some((v) => v.toLowerCase() === tag.toLowerCase())) {
        tags.push(tag);
      }
    }

    setText('');

    if (tags.length > value.length) {
      onChange(tags);
    }
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) {
      return;
    }

    if ((e.key === 'Enter' && text.trim()) || e.key === ',') {
      e.preventDefault();
      handleAdd(text);
    } else if (e.key === 'Backspace' && !text) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <Field id={id} label={t.vault.tags} hint={t.vault.tagsHint}>
      <div className={cx(CONTROL, FOCUS_RING, 'flex min-h-8 flex-wrap items-center gap-1 py-1 pr-2 pl-1.5')}>
        {value.map((tag) => (
          <span
            key={tag}
            className="bg-subtle flex max-w-full items-center gap-0.5 rounded-lg py-0.5 pr-0.5 pl-2 text-xs"
          >
            <span className="truncate">{tag}</span>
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
          list={`${id}-list`}
          maxLength={MAX_TAG_CHARS}
          autoComplete="off"
          aria-describedby={`${id}-note`}
          className="min-w-20 flex-1 bg-transparent px-1.5 outline-none"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => handleAdd(text)}
        />
        <datalist id={`${id}-list`}>
          {suggestions.map((tag) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
      </div>
    </Field>
  );
}
