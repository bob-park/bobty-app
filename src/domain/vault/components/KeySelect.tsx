import { useState } from 'react';

import type { Key } from '@/domain/vault/apis/keys.dto';
import SearchSelect from '@/shared/components/form/SearchSelect';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

interface KeySelectProps {
  keys: Key[];
  value: string;
  error?: string;
  onChange: (id: string) => void;
}

export default function KeySelect({ keys, value, error, onChange }: KeySelectProps) {
  // state
  const [query, setQuery] = useState('');

  // hooks
  const { t } = useI18n();

  // handle
  const nameOf = (key: Key) => (key.hasPrivateKey ? key.name : t.vault.keyLost(key.name));
  const chosen = keys.find((key) => key.id === value);
  const text = query.trim().toLowerCase();

  return (
    <SearchSelect
      label={t.vault.key}
      value={value}
      display={chosen ? nameOf(chosen) : t.vault.chooseKey}
      options={keys
        .filter((key) => key.name.toLowerCase().includes(text))
        .map((key) => ({ value: key.id, label: nameOf(key), detail: key.algorithm, icon: 'key' }))}
      query={query}
      onQuery={setQuery}
      searchLabel={t.vault.searchKeys}
      emptyText={keys.length === 0 ? t.vault.noKeys : t.vault.noKeyFound}
      hint={keys.length === 0 ? t.vault.noKeysHint : undefined}
      error={error}
      onChange={onChange}
    />
  );
}
