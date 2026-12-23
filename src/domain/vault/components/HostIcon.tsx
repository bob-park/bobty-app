import Icon from '@/shared/components/icons/Icon';
import { osLogo } from '@/utils/osLogo';

/** The logo of the server's system, known after the first login. */
export default function HostIcon({ os }: { os?: string }) {
  if (!os) {
    return <Icon name="server" />;
  }

  const { name, path } = osLogo(os);

  return (
    <svg viewBox="0 0 24 24" role="img" aria-label={name} className="block size-4 flex-none" fill="currentColor">
      <title>{name}</title>
      <path d={path} />
    </svg>
  );
}
