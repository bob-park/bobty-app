import HostList from '@/domain/vault/components/HostList';
import KeyList from '@/domain/vault/components/KeyList';
import KnownHostList from '@/domain/vault/components/KnownHostList';
import SnippetList from '@/domain/vault/components/SnippetList';
import { SIDEBAR } from '@/domain/vault/store/slice';
import SidebarDivider from '@/shared/components/SidebarDivider';
import type { IconName } from '@/shared/components/icons/Icon';
import Icon from '@/shared/components/icons/Icon';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';

import cx from 'classnames';

const SECTIONS = {
  servers: { icon: 'server', Section: HostList },
  keys: { icon: 'key', Section: KeyList },
  snippets: { icon: 'code', Section: SnippetList },
  knownHosts: { icon: 'shield', Section: KnownHostList },
} satisfies Record<string, { icon: IconName; Section: () => React.JSX.Element }>;

type SectionName = keyof typeof SECTIONS;

export default function VaultScreen() {
  // store
  const active = useStore((s) => s.vaultSection);
  const setActive = useStore((s) => s.showVault);
  const isSidebarOpen = useStore((s) => s.isSidebarOpen);
  const sidebarWidth = useStore((s) => s.sidebarWidth);
  const setSidebarWidth = useStore((s) => s.setSidebarWidth);

  // hooks
  const { t } = useI18n();

  // handle
  const names = Object.keys(SECTIONS) as SectionName[];

  return (
    <div className="flex h-full gap-2 px-2 pb-2">
      {isSidebarOpen && (
        <div className="enter-left relative flex-none" style={{ width: sidebarWidth }}>
          <nav aria-label={t.main.vault} className="flex h-full flex-col gap-0.5 overflow-y-auto p-1">
            {names.map((name) => (
              <button
                key={name}
                type="button"
                aria-current={active === name ? 'page' : undefined}
                className={cx(
                  'flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left',
                  active === name ? 'bg-accent-subtle font-semibold' : 'hover:bg-subtle',
                )}
                onClick={() => setActive(name)}
              >
                <Icon name={SECTIONS[name].icon} />
                <span className="truncate">{t.vault[name]}</span>
              </button>
            ))}
          </nav>
          <SidebarDivider
            edge="right"
            width={sidebarWidth}
            limits={SIDEBAR}
            label={t.main.resizeSidebar}
            onChange={setSidebarWidth}
          />
        </div>
      )}
      {/* All stay mounted, so switching never loses an open form. */}
      {names.map((name) => {
        const { Section } = SECTIONS[name];

        return (
          <div
            key={name}
            className={cx('@container min-w-0 flex-1 gap-2', active === name ? 'enter-fade flex' : 'hidden')}
          >
            <Section />
          </div>
        );
      })}
    </div>
  );
}
