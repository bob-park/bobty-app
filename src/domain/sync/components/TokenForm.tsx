import { useEffect, useRef, useState } from 'react';

import { useGitHubPage, useSyncTokenUpdate, useVaultLook } from '@/domain/sync/queries/sync';
import type { AppError } from '@/shared/api/common.dto';
import TextField from '@/shared/components/form/TextField';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { errorMessage } from '@/utils/errorMessage';

interface TokenFormProps {
  /** Replaces the token of a connection instead of starting one. */
  isChange?: boolean;
  /** `foundAt`: when the sync file of the account was last changed, null without one. */
  onLook?: (token: string, foundAt: string | null) => void;
  onChanged?: () => void;
  onCancel?: () => void;
}

export default function TokenForm({ isChange, onLook, onChanged, onCancel }: TokenFormProps) {
  // ref
  const input = useRef<HTMLInputElement>(null);

  // state
  const [token, setToken] = useState('');
  const [error, setError] = useState<AppError>();

  // hooks
  const { t } = useI18n();

  // queries
  const { openPage } = useGitHubPage('token');
  const { lookForVault, isLoading: isLooking } = useVaultLook({
    onSuccess: (foundAt) => onLook?.(token, foundAt),
    onError: setError,
  });
  const { updateSyncToken, isLoading: isChanging } = useSyncTokenUpdate({ onSuccess: onChanged, onError: setError });

  // useEffect
  // At first, and again when the token was refused.
  useEffect(() => input.current?.focus(), [error]);

  // handle
  const isBusy = isLooking || isChanging;
  const isOtherAccount = isChange && error?.code === 'SYNC_GONE';
  const message = error && (isOtherAccount ? t.sync.otherAccount : errorMessage(error, t.errors));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!token.trim() || isBusy) {
      return;
    }

    if (isChange) {
      updateSyncToken(token);
    } else {
      lookForVault(token);
    }
  };

  return (
    <form className="mt-2.5" onSubmit={handleSubmit}>
      <TextField
        ref={input}
        secret
        label={isChange ? t.sync.newToken : t.sync.token}
        hint={t.sync.tokenHint}
        error={message}
        value={token}
        readOnly={isBusy}
        onChange={(value) => {
          setToken(value);
          setError(undefined);
        }}
      />
      <div className="mt-3 flex items-center gap-2">
        <Button variant="ghost" icon="globe" className="mr-auto -ml-3.5" onClick={openPage}>
          {t.sync.makeToken}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {t.common.cancel}
          </Button>
        )}
        <Button type="submit" variant="primary" disabled={!token.trim() || isBusy}>
          {isChange ? t.sync.change : t.sync.confirm}
        </Button>
      </div>
    </form>
  );
}
