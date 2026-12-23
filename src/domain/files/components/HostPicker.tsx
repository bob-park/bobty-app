import type { Host } from '@/domain/vault/apis/hosts.dto';
import Icon from '@/shared/components/icons/Icon';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { visibleHosts } from '@/utils/hostList';

interface HostPickerProps {
  hosts: Host[];
  value?: string;
  onChange: (hostId?: string) => void;
}

/** The title of the server pane. Its empty option disconnects. */
export default function HostPicker({ hosts, value, onChange }: HostPickerProps) {
  // hooks
  const { t } = useI18n();

  // handle
  const byName = visibleHosts(hosts, [], { query: '', tags: [], sort: 'name' }).hosts;

  return (
    <span className="hover:bg-subtle relative -ml-1.5 flex min-w-0 items-center rounded-lg">
      <select
        aria-label={t.files.server}
        value={value ?? ''}
        className="h-7.5 min-w-0 cursor-pointer appearance-none truncate rounded-lg bg-transparent pr-7 pl-1.5 font-semibold"
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">{t.files.chooseServer}</option>
        {byName.map((host) => (
          <option key={host.id} value={host.id}>
            {host.name}
          </option>
        ))}
      </select>
      <span className="text-muted pointer-events-none absolute right-1.5">
        <Icon name="down" />
      </span>
    </span>
  );
}
