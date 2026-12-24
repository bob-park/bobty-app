import SecretResetBanner from '@/domain/vault/components/SecretResetBanner';
import ErrorAlert from '@/shared/components/error/ErrorAlert';
import { useStore } from '@/shared/store/rootStore';

/** The last failed action. Unreadable secrets come with the way out. */
export default function Alerts() {
  // store
  const isUnreadable = useStore((s) => s.error?.code === 'SECRET_UNREADABLE');

  return isUnreadable ? <SecretResetBanner /> : <ErrorAlert />;
}
