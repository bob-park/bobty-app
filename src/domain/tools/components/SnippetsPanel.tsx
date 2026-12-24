import { useState } from 'react';

import { terminals } from '@/domain/ssh/hooks/terminals';
import ToolPanel from '@/domain/tools/components/ToolPanel';
import type { ToolPanelProps } from '@/domain/tools/components/ToolSidebar';
import { useSnippets } from '@/domain/vault/queries/snippets';
import { FOCUS_RING } from '@/shared/components/form/Field';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';

import cx from 'classnames';

/** Acts on the active pane itself, not on another one of the same server. */
export default function SnippetsPanel({ pane }: ToolPanelProps) {
  // state
  const [query, setQuery] = useState('');

  // store
  const showVault = useStore((s) => s.showVault);

  // hooks
  const { t } = useI18n();

  // queries
  const { snippets } = useSnippets();

  // handle
  const text = query.trim().toLowerCase();
  const shown = snippets.filter((s) => `${s.name}\n${s.command}`.toLowerCase().includes(text));
  const isOff = pane.status !== 'connected';
  const handleUse = (how: 'run' | 'paste', command: string) => {
    const terminal = terminals.get(pane.id);

    terminal?.[how](command);
    terminal?.focus();
  };

  return (
    <ToolPanel
      isConnected
      title={t.tools.snippets}
      actions={<IconButton icon="plus" label={t.tools.addSnippet} onClick={() => showVault('snippets')} />}
    >
      <label
        className={cx(
          'border-base-300 text-muted mx-3 my-2 flex h-8 flex-none items-center gap-2 rounded-xl border px-3',
          FOCUS_RING,
        )}
      >
        <Icon name="search" />
        <input
          aria-label={t.tools.searchSnippets}
          placeholder={t.tools.searchSnippets}
          autoComplete="off"
          spellCheck={false}
          className="text-base-content placeholder:text-muted min-w-0 flex-1 bg-transparent outline-none"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {shown.length === 0 && (
        <p role="status" className="text-muted px-4 py-5 text-center">
          {snippets.length ? t.tools.noMatches : t.tools.noSnippets}
        </p>
      )}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {shown.map(({ id, name, command }) => (
          <li key={id} className="border-divider flex items-center gap-1 border-b py-2 pr-2 pl-3.5">
            <div className="min-w-0 flex-1">
              <b className="block truncate font-semibold" data-tip={name}>
                {name}
              </b>
              <span className="text-muted block truncate font-mono text-xs" data-tip={command}>
                {command}
              </span>
            </div>
            <IconButton
              icon="play"
              label={`${t.tools.run}: ${name}`}
              tip={isOff ? t.tools.connectFirst : t.tools.run}
              disabled={isOff}
              onClick={() => handleUse('run', command)}
            />
            <IconButton
              icon="paste"
              label={`${t.tools.paste}: ${name}`}
              tip={isOff ? t.tools.connectFirst : t.tools.paste}
              disabled={isOff}
              onClick={() => handleUse('paste', command)}
            />
          </li>
        ))}
      </ul>
    </ToolPanel>
  );
}
