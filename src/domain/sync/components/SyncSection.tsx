import { useEffect, useState } from 'react';

import PassphraseForm from '@/domain/sync/components/PassphraseForm';
import SyncStep from '@/domain/sync/components/SyncStep';
import TokenForm from '@/domain/sync/components/TokenForm';
import {
  useGitHubPage,
  useSyncDisconnect,
  useSyncEnabledUpdate,
  useSyncNow,
  useSyncStatus,
} from '@/domain/sync/queries/sync';
import ConfirmDialog from '@/shared/components/ConfirmDialog';
import Icon from '@/shared/components/icons/Icon';
import Button from '@/shared/components/settings/Button';
import SettingSection from '@/shared/components/settings/SettingSection';
import Switch from '@/shared/components/settings/Switch';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { ago, describeSync } from '@/utils/syncStatus';

const CHANGE_TOKEN = 'sync-change-token';
const CHANGE_PASSPHRASE = 'sync-change-passphrase';

/** The sync tab: a switch with the status, and the two steps that connect this device. */
export default function SyncSection({ onShowUpdates }: { onShowUpdates: () => void }) {
  // state
  const [isSettingUp, setIsSettingUp] = useState(false);
  /** Only while setting up; afterwards it is in the keychain. */
  const [setup, setSetup] = useState<{ token: string; foundAt: string | null }>();
  const [editing, setEditing] = useState<'token' | 'passphrase'>();
  const [isAsking, setIsAsking] = useState(false);
  const [now, setNow] = useState(Date.now);

  // hooks
  const { t } = useI18n();

  // queries
  const { openPage } = useGitHubPage('gists');
  const { status } = useSyncStatus();
  const { syncNow, isLoading: isSyncing } = useSyncNow();
  const { updateSyncEnabled } = useSyncEnabledUpdate();
  const { disconnectSync, isLoading: isDisconnecting } = useSyncDisconnect({
    onSuccess: () => {
      setIsAsking(false);
      setIsSettingUp(false);
      setEditing(undefined);
    },
  });

  // useEffect
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);

    return () => clearInterval(timer);
  }, []);

  if (!status) {
    return null;
  }

  // handle
  const isConnected = status.state !== 'off';
  const { title, detail, action } = describeSync(
    status,
    Math.max(now, 'at' in status ? (status.at ?? 0) : 0),
    t.sync,
    t.errors,
  );
  const isBusy = status.state === 'syncing' || isSyncing;
  // A stop that a form solves opens that form.
  const needed = action === 'token' ? 'token' : action === 'unlock' || action === 'create' ? 'passphrase' : undefined;
  const open = editing ?? needed;
  const passphraseMode = action === 'unlock' || action === 'create' ? action : 'change';

  const handleSwitch = (isOn: boolean) => {
    if (isConnected) {
      updateSyncEnabled(isOn);
    } else {
      setIsSettingUp(isOn);
      setSetup(undefined);
    }
  };

  const handleClose = (button: string) => {
    setEditing(undefined);
    requestAnimationFrame(() => document.getElementById(button)?.focus());
  };

  const handleConnected = () => {
    setSetup(undefined);
    setIsSettingUp(false);
    setEditing(undefined);
  };

  return (
    <>
      <SettingSection>
        <div className="flex items-center gap-3 py-3">
          {isBusy && (
            <span className="text-muted">
              <Icon name="spinner" />
            </span>
          )}
          {!isBusy && status.state === 'synced' && (
            <span className="text-success">
              <Icon name="check" />
            </span>
          )}
          {!isBusy && status.state === 'offline' && (
            <span className="text-muted">
              <Icon name="cloudOff" />
            </span>
          )}
          {!isBusy && status.state === 'stopped' && (
            <span className="text-error">
              <Icon name="warning" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{title}</h2>
            <p role="status" className="text-muted mt-0.5 text-[11px]">
              {isSettingUp && !isConnected ? t.sync.setup : detail}
            </p>
          </div>
          {isConnected && status.state !== 'paused' && !needed && (
            <Button icon="redo" disabled={isBusy} onClick={syncNow}>
              {t.sync.now}
            </Button>
          )}
          <Switch
            ariaLabel={t.sync.title}
            checked={isConnected ? status.state !== 'paused' : isSettingUp}
            onChange={handleSwitch}
          />
        </div>
        {(action === 'update' || action === 'gist') && (
          <div className="flex justify-end pb-3">
            {action === 'update' ? (
              <Button onClick={onShowUpdates}>{t.updates.check}</Button>
            ) : (
              <Button icon="globe" onClick={openPage}>
                {t.sync.openGist}
              </Button>
            )}
          </div>
        )}
      </SettingSection>
      {!isConnected && isSettingUp && (
        <SettingSection>
          <ol>
            <SyncStep
              number={1}
              title={t.sync.github}
              state={setup ? 'done' : 'open'}
              detail={t.sync.connected}
              change={{ id: CHANGE_TOKEN, label: t.sync.changeToken, onClick: () => setSetup(undefined) }}
            >
              <TokenForm onLook={(token, foundAt) => setSetup({ token, foundAt })} />
            </SyncStep>
            <SyncStep
              number={2}
              title={!setup ? t.sync.passphrase : setup.foundAt ? t.sync.unlock : t.sync.create}
              state={setup ? 'open' : 'waiting'}
            >
              {setup && (
                <PassphraseForm
                  key={setup.foundAt}
                  mode={setup.foundAt ? 'unlock' : 'create'}
                  token={setup.token}
                  hint={setup.foundAt ? t.sync.unlockHint(ago(Date.parse(setup.foundAt), now, t.sync)) : undefined}
                  onDone={handleConnected}
                  onExists={() => setSetup({ ...setup, foundAt: new Date().toISOString() })}
                />
              )}
            </SyncStep>
          </ol>
        </SettingSection>
      )}
      {isConnected && (
        <>
          <SettingSection>
            <ol>
              <SyncStep
                number={1}
                title={t.sync.github}
                state={open === 'token' ? 'open' : 'done'}
                detail={t.sync.connected}
                change={{ id: CHANGE_TOKEN, label: t.sync.changeToken, onClick: () => setEditing('token') }}
              >
                <TokenForm
                  isChange
                  onChanged={() => handleClose(CHANGE_TOKEN)}
                  onCancel={editing === 'token' ? () => handleClose(CHANGE_TOKEN) : undefined}
                />
              </SyncStep>
              <SyncStep
                number={2}
                title={
                  open !== 'passphrase'
                    ? t.sync.passphrase
                    : passphraseMode === 'unlock'
                      ? t.sync.unlockNew
                      : passphraseMode === 'create'
                        ? t.sync.create
                        : t.sync.changePassphrase
                }
                state={open === 'passphrase' ? 'open' : 'done'}
                detail={t.sync.passphraseSet}
                change={{
                  id: CHANGE_PASSPHRASE,
                  label: t.sync.changePassphrase,
                  onClick: () => setEditing('passphrase'),
                }}
              >
                <PassphraseForm
                  key={passphraseMode}
                  mode={passphraseMode}
                  onDone={() => handleClose(CHANGE_PASSPHRASE)}
                  onExists={syncNow}
                  onCancel={editing === 'passphrase' ? () => handleClose(CHANGE_PASSPHRASE) : undefined}
                />
              </SyncStep>
            </ol>
          </SettingSection>
          {!editing && (
            <div className="flex items-center gap-3">
              <Button variant="danger" icon="disconnect" onClick={() => setIsAsking(true)}>
                {t.sync.disconnect}
              </Button>
              <p className="text-muted text-[11px]">{t.sync.disconnectNote}</p>
            </div>
          )}
        </>
      )}
      {isAsking && (
        <ConfirmDialog
          title={t.sync.disconnectTitle}
          confirmLabel={t.sync.disconnect}
          icon="disconnect"
          danger
          disabled={isDisconnecting}
          onConfirm={disconnectSync}
          onClose={() => setIsAsking(false)}
        >
          {t.sync.disconnectBody}
        </ConfirmDialog>
      )}
    </>
  );
}
